import 'dotenv/config';
import http from 'http';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { WebSocketServer } from 'ws';
import { setContentInitializor, setupWSConnection } from 'y-websocket/bin/utils';
import { STARTER_TEMPLATES } from './constants';
import { InMemoryRoomStore, RoomStore } from './store/RoomStore';
import {
  CloudflareBlockedError,
  convertCodeforcesMath,
  fetchCodeforcesProblem,
  fetchProblemMetadataFromApi,
  parseCodeforcesHtml,
  parseCodeforcesTarget,
} from './services/cfParser';
import { createCodeRunner } from './services/codeRunner';
import { registerSocketHandlers } from './socket/registerSocketHandlers';
import { Language, ProblemData, RoomState, TestCase } from './types';

const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:3000';

const app = express();
const allowedOrigins = new Set([CLIENT_ORIGIN, 'http://localhost:3000', 'http://127.0.0.1:3000']);
const corsOriginCheck = (
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
) => {
  if (
    !origin ||
    CLIENT_ORIGIN === '*' ||
    allowedOrigins.has(origin) ||
    origin.startsWith('chrome-extension://') ||
    origin.startsWith('moz-extension://')
  ) {
    callback(null, true);
  } else {
    callback(null, false);
  }
};

app.use(
  cors({
    origin: corsOriginCheck,
    credentials: true,
  })
);
app.use(express.json({ limit: '5mb' }));

const httpServer = http.createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin: CLIENT_ORIGIN === '*' ? true : [CLIENT_ORIGIN, 'http://localhost:3000', 'http://127.0.0.1:3000'],
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

const roomStore: RoomStore = new InMemoryRoomStore();
const codeRunner = createCodeRunner();

registerSocketHandlers(io, roomStore);

// Initialize starter templates once per room document on the server
setContentInitializor(async (ydoc) => {
  ydoc.transact(() => {
    (['cpp', 'python', 'java'] as const).forEach((lang) => {
      const ytext = ydoc.getText(`code-${lang}`);
      if (ytext.length === 0) {
        ytext.insert(0, STARTER_TEMPLATES[lang]);
      }
    });
  });
});

// Attach y-websocket on /yjs without interfering with Socket.IO's /socket.io upgrades
const yjsWss = new WebSocketServer({ noServer: true });
httpServer.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/yjs' || url.pathname.startsWith('/yjs/')) {
    yjsWss.handleUpgrade(req, socket, head, (ws) => {
      const rawDocName = url.pathname.replace(/^\/yjs\/?/, '');
      const docName = decodeURIComponent(rawDocName || 'default');
      setupWSConnection(ws, req, { docName });
    });
  }
});

async function applyProblemToRoom(room: RoomState, problem: ProblemData) {
  room.problem = problem;
  const existingCustomTests = room.testCases.filter((tc) => !tc.isSample);
  const sampleTests: TestCase[] = (problem.sampleTests || []).map((tc, i) => ({
    id: tc.id || `sample-${i + 1}`,
    name: tc.name || `Sample ${i + 1}`,
    input: tc.input || '',
    expectedOutput: tc.expectedOutput || '',
    isSample: true,
  }));

  room.testCases = [...sampleTests, ...existingCustomTests];
  room.executionResults = {};
  room.compilerError = null;
  await roomStore.saveRoom(room);

  io.to(room.roomId).emit('problem:updated', problem);
  io.to(room.roomId).emit('tests:updated', room.testCases);
  io.to(room.roomId).emit('tests:results', {
    results: room.executionResults,
    compilerError: room.compilerError,
    isExecuting: room.isExecuting,
  });
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'cfcollab-server', timestamp: Date.now() });
});

app.post('/api/problem/fetch', async (req: Request, res: Response) => {
  const { input, roomId } = req.body as { input?: string; roomId?: string };

  if (!input || typeof input !== 'string') {
    res.status(400).json({ error: 'Please provide a Codeforces problem URL or ID.' });
    return;
  }

  try {
    const problem = await fetchCodeforcesProblem(input);
    if (roomId) {
      const room = await roomStore.getOrCreateRoom(roomId);
      await applyProblemToRoom(room, problem);
    }
    res.json({ problem });
  } catch (err) {
    if (err instanceof CloudflareBlockedError) {
      const metadata = await fetchProblemMetadataFromApi(
        err.target.contestId,
        err.target.index
      );
      res.status(403).json({
        blocked: true,
        reason: 'cloudflare',
        message: err.message,
        target: {
          ...err.target,
          title: metadata?.title,
          rating: metadata?.rating,
          tags: metadata?.tags,
        },
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Failed to fetch problem.';
    res.status(400).json({ error: message });
  }
});

/**
 * Push parsed or manually entered problem JSON into a room.
 * Supports both the frontend Cloudflare-fallback modal and future companion Chrome extensions.
 */
app.post('/api/rooms/:roomId/problem', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || '').trim();
  if (!roomId) {
    res.status(400).json({ error: 'Invalid roomId.' });
    return;
  }

  const body = (req.body?.problem ?? req.body) as Partial<ProblemData> & {
    problemUrlOrId?: string;
    statementText?: string;
    rawHtml?: string;
  };

  if (
    !body ||
    (!body.rawHtml &&
      !body.title &&
      !body.statementHtml &&
      !body.statementText &&
      !body.sampleTests)
  ) {
    res.status(400).json({
      error: 'Problem payload must include rawHtml, title, statement, or sample tests.',
    });
    return;
  }

  const parsedTarget = body.problemUrlOrId
    ? parseCodeforcesTarget(body.problemUrlOrId)
    : body.url
      ? parseCodeforcesTarget(body.url)
      : body.contestId && body.index
        ? parseCodeforcesTarget(`${body.contestId}${body.index}`)
        : null;

  if (body.rawHtml) {
    const parsedFromHtml = parseCodeforcesHtml(
      body.rawHtml,
      parsedTarget || {
        contestId: body.contestId,
        index: body.index?.toUpperCase(),
        problemId: body.problemId,
        url: body.url,
      },
      body.source || 'manual'
    );
    if (!parsedFromHtml) {
      res.status(400).json({
        error:
          'Could not find a Codeforces .problem-statement element inside the pasted HTML.',
      });
      return;
    }
    const room = await roomStore.getOrCreateRoom(roomId);
    await applyProblemToRoom(room, parsedFromHtml);
    res.json({ problem: parsedFromHtml, testCases: room.testCases });
    return;
  }

  const statementHtml = body.statementHtml
    ? convertCodeforcesMath(body.statementHtml)
    : body.statementText
      ? convertCodeforcesMath(
          body.statementText
            .split(/\n{2,}/)
            .map((p) => `<p>${p.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
            .join('')
        )
      : '<p><em>No problem statement provided.</em></p>';

  const sampleTests: TestCase[] = Array.isArray(body.sampleTests)
    ? body.sampleTests.map((t, idx) => ({
        id: t.id || `sample-${idx + 1}`,
        name: t.name || `Sample ${idx + 1}`,
        input: String(t.input ?? ''),
        expectedOutput: String(t.expectedOutput ?? ''),
        isSample: true,
      }))
    : [];

  const problem: ProblemData = {
    contestId: body.contestId || parsedTarget?.contestId,
    index: (body.index || parsedTarget?.index)?.toUpperCase(),
    problemId:
      body.problemId ||
      parsedTarget?.problemId ||
      (body.contestId && body.index ? `${body.contestId}${body.index.toUpperCase()}` : 'MANUAL'),
    url: body.url || parsedTarget?.url,
    title: body.title?.trim() || 'Custom / Manual Problem',
    timeLimit: body.timeLimit?.trim() || '1 second',
    memoryLimit: body.memoryLimit?.trim() || '256 megabytes',
    statementHtml,
    inputSpecHtml: body.inputSpecHtml ? convertCodeforcesMath(body.inputSpecHtml) : undefined,
    outputSpecHtml: body.outputSpecHtml ? convertCodeforcesMath(body.outputSpecHtml) : undefined,
    noteHtml: body.noteHtml ? convertCodeforcesMath(body.noteHtml) : undefined,
    sampleTests,
    source: body.source || 'manual',
  };

  const room = await roomStore.getOrCreateRoom(roomId);
  await applyProblemToRoom(room, problem);

  res.json({ problem, testCases: room.testCases });
});

/**
 * Competitive Companion browser extension webhook endpoint.
 * Accepts Competitive Companion JSON format: { name, group, url, timeLimit, memoryLimit, tests: [{ input, output }] }
 */
app.post('/api/rooms/:roomId/companion', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || '').trim();
  if (!roomId) {
    res.status(400).json({ error: 'Invalid roomId.' });
    return;
  }

  const body = req.body as {
    name?: string;
    group?: string;
    url?: string;
    timeLimit?: number;
    memoryLimit?: number;
    tests?: { input?: string; output?: string }[];
  };

  if (!body || (!body.name && !Array.isArray(body.tests))) {
    res.status(400).json({ error: 'Invalid Competitive Companion payload.' });
    return;
  }

  const parsedTarget = body.url ? parseCodeforcesTarget(body.url) : null;
  const timeLimitSec =
    typeof body.timeLimit === 'number'
      ? `${body.timeLimit / 1000} ${body.timeLimit === 1000 ? 'second' : 'seconds'}`
      : '1 second';
  const memoryLimitStr =
    typeof body.memoryLimit === 'number' ? `${body.memoryLimit} megabytes` : '256 megabytes';

  const sampleTests: TestCase[] = Array.isArray(body.tests)
    ? body.tests.map((t, idx) => ({
        id: `sample-${idx + 1}`,
        name: `Sample ${idx + 1}`,
        input: String(t.input ?? '').replace(/\r\n/g, '\n').trimEnd(),
        expectedOutput: String(t.output ?? '').replace(/\r\n/g, '\n').trimEnd(),
        isSample: true,
      }))
    : [];

  const problem: ProblemData = {
    contestId: parsedTarget?.contestId,
    index: parsedTarget?.index,
    problemId: parsedTarget?.problemId || 'COMPANION',
    url: body.url || parsedTarget?.url,
    title: body.name?.trim() || 'Competitive Companion Problem',
    timeLimit: timeLimitSec,
    memoryLimit: memoryLimitStr,
    statementHtml: `<p>${
      body.group ? `<strong>${body.group}</strong><br/>` : ''
    }Imported via Competitive Companion. ${
      body.url
        ? `<a href="${body.url}" target="_blank" rel="noopener noreferrer" class="text-emerald-400 underline">Open full statement on Codeforces</a>`
        : ''
    }</p>`,
    sampleTests,
    source: 'extension',
  };

  const room = await roomStore.getOrCreateRoom(roomId);
  await applyProblemToRoom(room, problem);

  res.json({ ok: true, problem, testCases: room.testCases });
});

app.post('/api/execute', async (req: Request, res: Response) => {
  const { roomId, language, code, testIds } = req.body as {
    roomId?: string;
    language?: Language;
    code?: string;
    testIds?: string[];
  };

  if (!roomId || !language || typeof code !== 'string') {
    res.status(400).json({ error: 'roomId, language, and code are required.' });
    return;
  }

  const room = await roomStore.getOrCreateRoom(roomId);
  const selectedTests =
    Array.isArray(testIds) && testIds.length > 0
      ? room.testCases.filter((tc) => testIds.includes(tc.id))
      : room.testCases;

  if (selectedTests.length === 0) {
    res.status(400).json({ error: 'No test cases available to execute.' });
    return;
  }

  room.isExecuting = true;
  await roomStore.saveRoom(room);
  io.to(roomId).emit('tests:executing', {
    isExecuting: true,
    testIds: selectedTests.map((t) => t.id),
  });

  try {
    const { results, compilerError } = await codeRunner.executeAll({
      language,
      code,
      testCases: selectedTests,
    });

    if (!Array.isArray(testIds) || testIds.length === 0) {
      room.executionResults = {};
    }
    for (const r of results) {
      room.executionResults[r.testId] = r;
    }
    room.compilerError = compilerError;
    room.isExecuting = false;
    await roomStore.saveRoom(room);

    io.to(roomId).emit('tests:results', {
      results: room.executionResults,
      compilerError: room.compilerError,
      isExecuting: false,
    });

    res.json({
      results,
      executionResults: room.executionResults,
      compilerError,
    });
  } catch (err) {
    room.isExecuting = false;
    const msg = err instanceof Error ? err.message : 'Execution failed';
    room.compilerError = msg;
    await roomStore.saveRoom(room);

    io.to(roomId).emit('tests:results', {
      results: room.executionResults,
      compilerError: msg,
      isExecuting: false,
    });

    res.status(500).json({ error: msg });
  }
});

httpServer.listen(PORT, () => {
  console.log(`CFCollab server running on http://localhost:${PORT}`);
  console.log(`Yjs WebSocket server attached at ws://localhost:${PORT}/yjs`);
});
