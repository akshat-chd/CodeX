import axios, { AxiosError } from 'axios';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { ExecutionVerdict, Language, TestCase, TestExecutionResult } from '../types';

export interface ExecuteRequest {
  language: Language;
  code: string;
  testCases: TestCase[];
  timeLimitMs?: number;
}

export interface ExecuteBatchResult {
  results: TestExecutionResult[];
  compilerError: string | null;
}

export interface CodeRunner {
  executeAll(req: ExecuteRequest): Promise<ExecuteBatchResult>;
}

interface PistonRuntime {
  language: string;
  version: string;
  aliases: string[];
}

interface PistonResponse {
  language: string;
  version: string;
  compile?: {
    stdout: string;
    stderr: string;
    code: number | null;
    signal: string | null;
    output: string;
  };
  run: {
    stdout: string;
    stderr: string;
    code: number | null;
    signal: string | null;
    output: string;
  };
}

const MAX_OUTPUT_CHARS = 128 * 1024;

function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... [output truncated at 128 KB]`;
}

function normalizeForVerdict(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trimEnd();
}

export class PistonRunner implements CodeRunner {
  private readonly apiUrl: string;
  private runtimeCache: Map<Language, { language: string; version: string; fileName: string }> | null =
    null;

  constructor(apiUrl?: string) {
    this.apiUrl = apiUrl || process.env.PISTON_API_URL || 'https://emkc.org/api/v2/piston/execute';
  }

  private async resolveRuntime(
    lang: Language
  ): Promise<{ language: string; version: string; fileName: string }> {
    if (this.runtimeCache?.has(lang)) {
      return this.runtimeCache.get(lang)!;
    }

    const defaults: Record<Language, { language: string; version: string; fileName: string }> = {
      cpp: { language: 'c++', version: '10.2.0', fileName: 'main.cpp' },
      python: { language: 'python', version: '3.10.0', fileName: 'main.py' },
      java: { language: 'java', version: '15.0.2', fileName: 'Main.java' },
    };

    try {
      const runtimesUrl = this.apiUrl.replace(/\/execute\/?$/, '/runtimes');
      const { data } = await axios.get<PistonRuntime[]>(runtimesUrl, { timeout: 5000 });
      const cache = new Map<Language, { language: string; version: string; fileName: string }>();

      const cppRuntime = data.find(
        (r) => r.language === 'c++' || r.aliases?.includes('cpp') || r.aliases?.includes('g++')
      );
      const pyRuntime = data.find(
        (r) => r.language === 'python' || r.aliases?.includes('py') || r.aliases?.includes('python3')
      );
      const javaRuntime = data.find((r) => r.language === 'java');

      cache.set(
        'cpp',
        cppRuntime
          ? { language: cppRuntime.language, version: cppRuntime.version, fileName: 'main.cpp' }
          : defaults.cpp
      );
      cache.set(
        'python',
        pyRuntime
          ? { language: pyRuntime.language, version: pyRuntime.version, fileName: 'main.py' }
          : defaults.python
      );
      cache.set(
        'java',
        javaRuntime
          ? { language: javaRuntime.language, version: javaRuntime.version, fileName: 'Main.java' }
          : defaults.java
      );

      this.runtimeCache = cache;
      return cache.get(lang) || defaults[lang];
    } catch {
      return defaults[lang];
    }
  }

  private async executeSingle(
    runtime: { language: string; version: string; fileName: string },
    code: string,
    testCase: TestCase,
    timeLimitMs: number
  ): Promise<TestExecutionResult> {
    const start = Date.now();
    try {
      const { data } = await axios.post<PistonResponse>(
        this.apiUrl,
        {
          language: runtime.language,
          version: runtime.version,
          files: [{ name: runtime.fileName, content: code }],
          stdin: testCase.input,
          compile_timeout: 10000,
          run_timeout: Math.min(Math.max(timeLimitMs, 1000), 5000),
        },
        { timeout: 15000 }
      );

      const elapsed = Date.now() - start;

      if (data.compile && data.compile.code !== 0) {
        const compileErr = (data.compile.stderr || data.compile.output || 'Compilation failed').trim();
        return {
          testId: testCase.id,
          testName: testCase.name,
          verdict: 'CE',
          stdout: '',
          stderr: compileErr,
          compileOutput: compileErr,
          expectedOutput: testCase.expectedOutput,
          actualOutput: '',
          runtimeMs: elapsed,
          exitCode: data.compile.code,
        };
      }

      const actualOutput = truncateOutput((data.run.stdout || '').replace(/\r\n/g, '\n'));
      const stderr = truncateOutput((data.run.stderr || '').trim());

      let verdict: ExecutionVerdict = 'WA';
      if (data.run.signal === 'SIGKILL' || data.run.signal === 'SIGTERM') {
        verdict = 'TLE';
      } else if (data.run.code !== 0) {
        verdict = 'RE';
      } else if (testCase.expectedOutput.trim() === '' && actualOutput.trim() === '') {
        verdict = 'AC';
      } else if (testCase.expectedOutput === '') {
        // Custom test without expected output: ran cleanly
        verdict = 'AC';
      } else if (
        normalizeForVerdict(actualOutput) === normalizeForVerdict(testCase.expectedOutput)
      ) {
        verdict = 'AC';
      }

      return {
        testId: testCase.id,
        testName: testCase.name,
        verdict,
        stdout: actualOutput,
        stderr,
        expectedOutput: testCase.expectedOutput,
        actualOutput,
        runtimeMs: elapsed,
        exitCode: data.run.code,
      };
    } catch (err) {
      const elapsed = Date.now() - start;
      const axiosErr = err as AxiosError<{ message?: string }>;
      const status = axiosErr.response?.status;
      const msg =
        axiosErr.response?.data?.message ||
        (err instanceof Error ? err.message : 'Execution request failed');
      return {
        testId: testCase.id,
        testName: testCase.name,
        verdict: 'ERR',
        stdout: '',
        stderr: msg,
        expectedOutput: testCase.expectedOutput,
        actualOutput: '',
        runtimeMs: elapsed,
        exitCode: status ?? null,
      };
    }
  }

  async executeAll(req: ExecuteRequest): Promise<ExecuteBatchResult> {
    if (req.testCases.length === 0) {
      return { results: [], compilerError: null };
    }

    const runtime = await this.resolveRuntime(req.language);
    const timeLimitMs = req.timeLimitMs ?? 3000;

    // Run first test case first to fail fast on Compilation Error (CE) or API auth block
    const firstResult = await this.executeSingle(runtime, req.code, req.testCases[0], timeLimitMs);

    if (
      firstResult.verdict === 'ERR' &&
      (firstResult.exitCode === 401 || firstResult.exitCode === 403) &&
      process.env.DISABLE_LOCAL_FALLBACK !== 'true'
    ) {
      console.warn(
        `Piston API returned HTTP ${firstResult.exitCode}; falling back to LocalRunner.`
      );
      return new LocalRunner().executeAll(req);
    }
    if (firstResult.verdict === 'CE') {
      const compilerError = firstResult.compileOutput || firstResult.stderr || 'Compilation Error';
      const remaining: TestExecutionResult[] = req.testCases.slice(1).map((tc) => ({
        ...firstResult,
        testId: tc.id,
        testName: tc.name,
        expectedOutput: tc.expectedOutput,
      }));
      return {
        results: [firstResult, ...remaining],
        compilerError,
      };
    }

    // Run remaining tests sequentially (skip delay when using self-hosted Piston)
    const isPublicEmkc = this.apiUrl.includes('emkc.org');
    const results: TestExecutionResult[] = [firstResult];
    for (let i = 1; i < req.testCases.length; i++) {
      if (isPublicEmkc) {
        await new Promise((r) => setTimeout(r, 220));
      }
      const res = await this.executeSingle(runtime, req.code, req.testCases[i], timeLimitMs);
      results.push(res);
    }

    return {
      results,
      compilerError: null,
    };
  }
}

/**
 * Stubbed Judge0Runner implementing CodeRunner so the provider can be swapped via RUNNER_PROVIDER=judge0.
 */
export class Judge0Runner implements CodeRunner {
  private readonly apiUrl: string;
  private readonly apiKey: string;

  constructor() {
    this.apiUrl = process.env.JUDGE0_API_URL || 'https://judge0-ce.p.rapidapi.com';
    this.apiKey = process.env.JUDGE0_API_KEY || '';
  }

  async executeAll(req: ExecuteRequest): Promise<ExecuteBatchResult> {
    if (!this.apiKey && this.apiUrl.includes('rapidapi')) {
      throw new Error(
        'Judge0Runner is configured but JUDGE0_API_KEY is missing. Set JUDGE0_API_KEY or switch RUNNER_PROVIDER=piston.'
      );
    }

    // Stubbed Judge0 integration structure:
    // Language IDs: C++ (GCC 9.2.0) = 54, Python 3 = 71, Java (OpenJDK 13) = 62
    const languageIds: Record<Language, number> = {
      cpp: 54,
      python: 71,
      java: 62,
    };

    throw new Error(
      `Judge0Runner stub invoked for language_id=${languageIds[req.language]} at ${this.apiUrl}. Complete Judge0 submission polling or set RUNNER_PROVIDER=piston.`
    );
  }
}

/**
 * Optional LocalRunner for local development/testing when external runner APIs are unavailable.
 * Enable via RUNNER_PROVIDER=local.
 */
export class LocalRunner implements CodeRunner {
  private runProcess(
    cmd: string,
    args: string[],
    opts: { cwd: string; stdin?: string; timeoutMs: number }
  ): Promise<{ stdout: string; stderr: string; code: number | null; timedOut: boolean }> {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { cwd: opts.cwd });
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, opts.timeoutMs);

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ stdout, stderr, code, timedOut });
      });

      if (opts.stdin !== undefined) {
        child.stdin.write(opts.stdin);
      }
      child.stdin.end();
    });
  }

  async executeAll(req: ExecuteRequest): Promise<ExecuteBatchResult> {
    if (req.testCases.length === 0) {
      return { results: [], compilerError: null };
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cfcollab-run-'));
    const timeLimitMs = req.timeLimitMs ?? 3000;

    try {
      let runCmd = '';
      let runArgs: string[] = [];

      if (req.language === 'cpp') {
        const src = path.join(tmpDir, 'main.cpp');
        const bin = path.join(tmpDir, 'main');
        await fs.writeFile(src, req.code, 'utf8');
        const comp = await this.runProcess('g++', ['-std=c++17', '-O2', src, '-o', bin], {
          cwd: tmpDir,
          timeoutMs: 10000,
        });
        if (comp.code !== 0) {
          const compileErr = (comp.stderr || comp.stdout || 'Compilation Error').trim();
          return {
            compilerError: compileErr,
            results: req.testCases.map((tc) => ({
              testId: tc.id,
              testName: tc.name,
              verdict: 'CE',
              stdout: '',
              stderr: compileErr,
              compileOutput: compileErr,
              expectedOutput: tc.expectedOutput,
              actualOutput: '',
              runtimeMs: 0,
              exitCode: comp.code,
            })),
          };
        }
        runCmd = bin;
      } else if (req.language === 'python') {
        const src = path.join(tmpDir, 'main.py');
        await fs.writeFile(src, req.code, 'utf8');
        runCmd = 'python3';
        runArgs = [src];
      } else {
        const src = path.join(tmpDir, 'Main.java');
        await fs.writeFile(src, req.code, 'utf8');
        const comp = await this.runProcess('javac', [src], {
          cwd: tmpDir,
          timeoutMs: 10000,
        });
        if (comp.code !== 0) {
          const compileErr = (comp.stderr || comp.stdout || 'Compilation Error').trim();
          return {
            compilerError: compileErr,
            results: req.testCases.map((tc) => ({
              testId: tc.id,
              testName: tc.name,
              verdict: 'CE',
              stdout: '',
              stderr: compileErr,
              compileOutput: compileErr,
              expectedOutput: tc.expectedOutput,
              actualOutput: '',
              runtimeMs: 0,
              exitCode: comp.code,
            })),
          };
        }
        runCmd = 'java';
        runArgs = ['-cp', tmpDir, 'Main'];
      }

      const results: TestExecutionResult[] = [];
      for (const tc of req.testCases) {
        const start = Date.now();
        const res = await this.runProcess(runCmd, runArgs, {
          cwd: tmpDir,
          stdin: tc.input,
          timeoutMs: timeLimitMs,
        });
        const elapsed = Date.now() - start;
        const actualOutput = truncateOutput(res.stdout.replace(/\r\n/g, '\n'));

        let verdict: ExecutionVerdict = 'WA';
        if (res.timedOut) {
          verdict = 'TLE';
        } else if (res.code !== 0) {
          verdict = 'RE';
        } else if (
          tc.expectedOutput === '' ||
          normalizeForVerdict(actualOutput) === normalizeForVerdict(tc.expectedOutput)
        ) {
          verdict = 'AC';
        }

        results.push({
          testId: tc.id,
          testName: tc.name,
          verdict,
          stdout: actualOutput,
          stderr: truncateOutput(res.stderr.trim()),
          expectedOutput: tc.expectedOutput,
          actualOutput,
          runtimeMs: elapsed,
          exitCode: res.code,
        });
      }

      return { results, compilerError: null };
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

class AsyncSemaphore {
  private active = 0;
  private readonly queue: (() => void)[] = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export class QueuedCodeRunner implements CodeRunner {
  private readonly semaphore: AsyncSemaphore;

  constructor(
    private readonly inner: CodeRunner,
    maxConcurrent = Number(process.env.MAX_CONCURRENT_EXECUTIONS || 2)
  ) {
    this.semaphore = new AsyncSemaphore(Math.max(1, maxConcurrent));
  }

  executeAll(req: ExecuteRequest): Promise<ExecuteBatchResult> {
    return this.semaphore.run(() => this.inner.executeAll(req));
  }
}

export function createCodeRunner(): CodeRunner {
  const provider = (process.env.RUNNER_PROVIDER || 'piston').toLowerCase();
  let runner: CodeRunner;
  if (provider === 'judge0') {
    runner = new Judge0Runner();
  } else if (provider === 'local') {
    runner = new LocalRunner();
  } else {
    runner = new PistonRunner();
  }
  return new QueuedCodeRunner(runner);
}
