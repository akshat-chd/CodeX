export type Language = 'cpp' | 'python' | 'java';

export interface TestCase {
  id: string;
  name: string;
  input: string;
  expectedOutput: string;
  isSample: boolean;
}

export interface ProblemData {
  contestId?: string;
  index?: string;
  problemId: string;
  url?: string;
  title: string;
  timeLimit: string;
  memoryLimit: string;
  statementHtml: string;
  inputSpecHtml?: string;
  outputSpecHtml?: string;
  noteHtml?: string;
  sampleTests: TestCase[];
  source: 'codeforces' | 'manual' | 'extension';
}

export type ExecutionVerdict = 'AC' | 'WA' | 'TLE' | 'RE' | 'CE' | 'ERR';

export interface TestExecutionResult {
  testId: string;
  testName: string;
  verdict: ExecutionVerdict;
  stdout: string;
  stderr: string;
  compileOutput?: string;
  expectedOutput: string;
  actualOutput: string;
  runtimeMs: number;
  exitCode: number | null;
}

export interface RoomParticipant {
  socketId: string;
  userId: string;
  name: string;
  color: string;
  peerId?: string;
  inVoice: boolean;
  muted: boolean;
}

export interface RoomState {
  roomId: string;
  problem: ProblemData | null;
  language: Language;
  testCases: TestCase[];
  executionResults: Record<string, TestExecutionResult>;
  compilerError: string | null;
  isExecuting: boolean;
  whiteboardElements: Record<string, unknown>[];
  participants: RoomParticipant[];
  createdAt: number;
  updatedAt: number;
}
