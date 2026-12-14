import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import { Server as SocketIOServer } from 'socket.io';
import { WebSocketServer } from 'ws';
import { docs as yjsDocs, setContentInitializor, setupWSConnection } from 'y-websocket/bin/utils';
import { STARTER_TEMPLATES } from './constants';
import { InMemoryRoomStore, RoomStore } from './store/RoomStore';
import {
  CloudflareBlockedError,
  convertCodeforcesMath,
  fetchCodeforcesProblem,
  fetchProblemMetadataFromApi,
  parseCodeforcesHtml,
  parseCodeforcesPlainText,
  parseCodeforcesTarget,
  sanitizeProblemHtml,
  searchCodeforcesProblems,
} from './services/cfParser';
import { problemCache } from './services/problemCache';
import { createCodeRunner } from './services/codeRunner';
import {
  isUserAuthorizedInRoom,
  registerSocketHandlers,
} from './socket/registerSocketHandlers';
import { createZipFromDirectory } from './utils/zipBuilder';
import { Language, ProblemData, RoomState, RoomVisibility, TestCase } from './types';

const PORT = Number(process.env.PORT || 4000);
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:3000';
const ROOM_IDLE_TTL_MS = Number(process.env.ROOM_IDLE_TTL_MINUTES || 720) * 60 * 1000;

const app = express();
app.set('trust proxy', true);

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
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Simple sliding-window rate limiter to protect EC2 CPU/memory on code execution & fetching
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a few seconds before trying again.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

const executeLimiter = createRateLimiter(25, 60_000);
const fetchLimiter = createRateLimiter(30, 60_000);

const httpServer = http.createServer(app);

const io = new SocketIOServer(httpServer, {
  cors: {
    origin:
      CLIENT_ORIGIN === '*'
        ? true
        : [CLIENT_ORIGIN, 'http://localhost:3000', 'http://127.0.0.1:3000'],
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
httpServer.on('upgrade', async (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname === '/yjs' || url.pathname.startsWith('/yjs/')) {
    const rawDocName = url.pathname.replace(/^\/yjs\/?/, '');
    const docName = decodeURIComponent(rawDocName || '');
    const room = docName ? await roomStore.getRoom(docName) : undefined;
    if (socket.destroyed) return;
    if (!room) {
      socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
      socket.destroy();
      return;
    }
    const userId = url.searchParams.get('userId') || '';
    if (room.visibility === 'private' && !isUserAuthorizedInRoom(room, userId)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }
    yjsWss.handleUpgrade(req, socket, head, (ws) => {
      setupWSConnection(ws, req, { docName });
    });
  }
});

// Periodic cleanup for idle rooms + orphaned in-memory Yjs docs
const cleanupInterval = setInterval(async () => {
  try {
    const removedIds = await roomStore.cleanupIdleRooms(ROOM_IDLE_TTL_MS);
    for (const roomId of removedIds) {
      const doc = yjsDocs.get(roomId);
      if (doc && doc.conns.size === 0) {
        doc.destroy();
        yjsDocs.delete(roomId);
      }
    }
  } catch {
    // ignore cleanup errors
  }
}, 15 * 60 * 1000);
cleanupInterval.unref();

function generateUniqueRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let result = '';
  for (let i = 0; i < 8; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

async function applyProblemToRoom(room: RoomState, problem: ProblemData) {
  room.problem = problem;
  problemCache.set(problem);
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

app.get('/api/health', async (_req: Request, res: Response) => {
  const roomIds = await roomStore.listRoomIds();
  res.json({
    ok: true,
    service: 'cfcollab-server',
    activeRooms: roomIds.length,
    yjsDocs: yjsDocs.size,
    timestamp: Date.now(),
  });
});

app.post('/api/rooms', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    roomId?: string;
    name?: string;
    description?: string;
    visibility?: RoomVisibility;
    maxParticipants?: number;
    adminUserId?: string;
    adminName?: string;
    problemInput?: string;
  };

  const requested = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  if (requested && !/^[A-Za-z0-9_-]{4,32}$/.test(requested)) {
    res.status(400).json({ error: 'Invalid Room ID format.' });
    return;
  }

  let roomId = requested || generateUniqueRoomId();
  while (!requested && (await roomStore.getRoom(roomId))) {
    roomId = generateUniqueRoomId();
  }

  const room = await roomStore.createRoom({
    roomId,
    name: body.name,
    description: body.description,
    visibility: body.visibility,
    maxParticipants: body.maxParticipants,
    adminUserId: body.adminUserId,
    adminName: body.adminName,
  });

  if (body.problemInput && body.problemInput.trim()) {
    try {
      const problem = await fetchCodeforcesProblem(body.problemInput.trim());
      await applyProblemToRoom(room, problem);
    } catch {
      // Optional initial problem may hit Cloudflare 403; room creation still succeeds
    }
  }

  res.status(201).json({
    roomId: room.roomId,
    name: room.name,
    visibility: room.visibility,
    createdAt: room.createdAt,
  });
});

app.get('/api/rooms/public', async (_req: Request, res: Response) => {
  const rooms = await roomStore.listPublicRooms();
  res.json({ rooms });
});

app.get('/api/rooms/:roomId', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || '').trim();
  const userId = String(req.query.userId || '').trim();
  if (!roomId) {
    res.status(400).json({ exists: false, error: 'Invalid roomId.' });
    return;
  }

  const room = await roomStore.getRoom(roomId);
  if (!room) {
    res.status(404).json({ exists: false, error: 'Room not found or has expired.' });
    return;
  }

  const isAdmin = Boolean(userId && room.adminUserId === userId);
  const isKicked = Boolean(userId && room.kickedUserIds.includes(userId));
  const isApproved = Boolean(userId && isUserAuthorizedInRoom(room, userId));
  const isFull =
    room.participants.length >= room.maxParticipants &&
    !room.participants.some((p) => p.userId === userId);

  res.json({
    exists: true,
    roomId: room.roomId,
    name: room.name,
    description: room.description,
    visibility: room.visibility,
    adminName: room.adminName,
    participantCount: room.participants.length,
    maxParticipants: room.maxParticipants,
    isAdmin,
    isApproved,
    isKicked,
    isFull,
    requiresApproval: room.visibility === 'private' && !isApproved && !isAdmin,
  });
});

let cachedExtensionZip: Buffer | null = null;

function resolveExtensionDirectory(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'extension'),
    path.resolve(process.cwd(), '../extension'),
    path.resolve(__dirname, '../../extension'),
    path.resolve(__dirname, '../../../extension'),
    '/app/extension',
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) {
      return dir;
    }
  }
  return null;
}

app.get('/api/extension/download', (_req: Request, res: Response) => {
  const extDir = resolveExtensionDirectory();
  if (!extDir) {
    res.status(404).json({ error: 'Extension files not found on server.' });
    return;
  }

  if (!cachedExtensionZip || process.env.NODE_ENV !== 'production') {
    cachedExtensionZip = createZipFromDirectory(extDir);
  }

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="cfcollab-extension.zip"');
  res.send(cachedExtensionZip);
});

app.get('/api/problem/cached', (_req: Request, res: Response) => {
  res.json({ problems: problemCache.listSummaries(24) });
});

app.get('/api/problem/search', async (req: Request, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ results: [] });
    return;
  }
  const results = await searchCodeforcesProblems(q, problemCache.getCachedIdSet(), 8);
  res.json({ results });
});

app.post('/api/problem/fetch', fetchLimiter, async (req: Request, res: Response) => {
  const { input, roomId } = req.body as { input?: string; roomId?: string };

  if (!input || typeof input !== 'string') {
    res.status(400).json({ error: 'Please provide a Codeforces problem URL or ID.' });
    return;
  }

  let targetRoom: RoomState | undefined;
  if (roomId) {
    targetRoom = await roomStore.getRoom(roomId);
    if (!targetRoom) {
      res.status(404).json({ error: 'Room does not exist.' });
      return;
    }
  }

  try {
    const problem = await fetchCodeforcesProblem(input);
    if (targetRoom) {
      await applyProblemToRoom(targetRoom, problem);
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
 * Push parsed or manually entered problem JSON (or bookmarklet form-POST) into an existing room.
 */
app.post('/api/rooms/:roomId/problem', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || '').trim();
  if (!roomId) {
    res.status(400).json({ error: 'Invalid roomId.' });
    return;
  }

  const room = await roomStore.getRoom(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room does not exist or has expired.' });
    return;
  }

  const isFormPost = Boolean(req.is('application/x-www-form-urlencoded'));
  const body = (req.body?.problem ?? req.body) as Partial<ProblemData> & {
    problemUrlOrId?: string;
    statementText?: string;
    rawHtml?: string;
    smartInput?: string;
    closePopup?: string;
  };

  if (
    !body ||
    (!body.rawHtml &&
      !body.smartInput &&
      !body.title &&
      !body.statementHtml &&
      !body.statementText &&
      !body.sampleTests)
  ) {
    res.status(400).json({
      error: 'Problem payload must include pasted content, title, statement, or sample tests.',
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

  const rawBlob = body.rawHtml || body.smartInput;
  if (rawBlob) {
    const looksLikeHtml = /<div[^>]*problem-statement/i.test(rawBlob) || /<\s*(p|div|span|html|body)\b/i.test(rawBlob);
    const targetMeta = parsedTarget || {
      contestId: body.contestId,
      index: body.index?.toUpperCase(),
      problemId: body.problemId,
      url: body.url,
    };

    let parsed = looksLikeHtml
      ? parseCodeforcesHtml(rawBlob, targetMeta, body.source || 'manual')
      : null;

    if (!parsed && !looksLikeHtml) {
      parsed = parseCodeforcesPlainText(rawBlob, targetMeta, body.title);
    }

    if (!parsed) {
      res.status(400).json({
        error: looksLikeHtml
          ? 'Could not find a Codeforces .problem-statement element inside the pasted HTML.'
          : 'Could not extract a Codeforces problem from the pasted text. Try copying from the problem title down through the Examples.',
      });
      return;
    }

    if (parsed.contestId && parsed.index && !parsed.rating) {
      const apiMeta = await fetchProblemMetadataFromApi(parsed.contestId, parsed.index);
      if (apiMeta) {
        parsed.rating = apiMeta.rating;
        parsed.tags = apiMeta.tags;
      }
    }

    await applyProblemToRoom(room, parsed);

    if (isFormPost || body.closePopup === '1') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(
        `<!doctype html><html><body style="margin:0;background:#0d1015;color:#78ace3;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center"><div><h2 style="margin:0 0 8px">Synced to Room ${roomId}</h2><p style="color:#a1a1aa;font-size:13px;margin:0">You can close this tab now.</p></div><script>setTimeout(()=>window.close(),700)</script></body></html>`
      );
      return;
    }

    res.json({ problem: parsed, testCases: room.testCases });
    return;
  }

  const statementHtml = body.statementHtml
    ? sanitizeProblemHtml(convertCodeforcesMath(body.statementHtml))
    : body.statementText
      ? convertCodeforcesMath(
          body.statementText
            .split(/\n{2,}/)
            .map(
              (p) =>
                `<p>${p.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`
            )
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
    inputSpecHtml: body.inputSpecHtml
      ? sanitizeProblemHtml(convertCodeforcesMath(body.inputSpecHtml))
      : undefined,
    outputSpecHtml: body.outputSpecHtml
      ? sanitizeProblemHtml(convertCodeforcesMath(body.outputSpecHtml))
      : undefined,
    noteHtml: body.noteHtml
      ? sanitizeProblemHtml(convertCodeforcesMath(body.noteHtml))
      : undefined,
    sampleTests,
    source: body.source || 'manual',
  };

  await applyProblemToRoom(room, problem);
  res.json({ problem, testCases: room.testCases });
});

/**
 * 1-Click room creation + problem import for the extension when no room tab is open yet.
 */
app.post('/api/rooms/quick-import', async (req: Request, res: Response) => {
  const body = (req.body || {}) as {
    rawHtml?: string;
    url?: string;
    adminUserId?: string;
    adminName?: string;
  };

  if (!body.rawHtml) {
    res.status(400).json({ error: 'Missing rawHtml in quick-import payload.' });
    return;
  }

  const parsedTarget = body.url ? parseCodeforcesTarget(body.url) : null;
  const parsed = parseCodeforcesHtml(
    body.rawHtml,
    parsedTarget || { url: body.url },
    'extension'
  );
  if (!parsed) {
    res.status(400).json({ error: 'Could not parse Codeforces problem HTML.' });
    return;
  }

  if (parsed.contestId && parsed.index && !parsed.rating) {
    const apiMeta = await fetchProblemMetadataFromApi(parsed.contestId, parsed.index);
    if (apiMeta) {
      parsed.rating = apiMeta.rating;
      parsed.tags = apiMeta.tags;
    }
  }

  let roomId = generateUniqueRoomId();
  while (await roomStore.getRoom(roomId)) {
    roomId = generateUniqueRoomId();
  }

  const room = await roomStore.createRoom({
    roomId,
    name: parsed.problemId && parsed.problemId !== 'MANUAL' ? `CF ${parsed.problemId}` : parsed.title,
    visibility: 'public',
    adminUserId: body.adminUserId,
    adminName: body.adminName || 'CF Importer',
  });

  await applyProblemToRoom(room, parsed);

  res.status(201).json({
    roomId: room.roomId,
    problem: parsed,
  });
});

/**
 * Competitive Companion browser extension webhook endpoint.
 */
app.post('/api/rooms/:roomId/companion', async (req: Request, res: Response) => {
  const roomId = String(req.params.roomId || '').trim();
  if (!roomId) {
    res.status(400).json({ error: 'Invalid roomId.' });
    return;
  }

  const room = await roomStore.getRoom(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room does not exist or has expired.' });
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

  const safeGroup = body.group
    ? `<strong>${body.group.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</strong><br/>`
    : '';
  const safeUrl =
    body.url && /^https?:\/\//i.test(body.url)
      ? `<a href="${body.url.replace(/"/g, '&quot;')}" target="_blank" rel="noopener noreferrer" class="text-emerald-400 underline">Open full statement on Codeforces</a>`
      : '';

  const problem: ProblemData = {
    contestId: parsedTarget?.contestId,
    index: parsedTarget?.index,
    problemId: parsedTarget?.problemId || 'COMPANION',
    url: body.url || parsedTarget?.url,
    title: body.name?.trim() || 'Competitive Companion Problem',
    timeLimit: timeLimitSec,
    memoryLimit: memoryLimitStr,
    statementHtml: `<p>${safeGroup}Imported via Competitive Companion. ${safeUrl}</p>`,
    sampleTests,
    source: 'extension',
  };

  await applyProblemToRoom(room, problem);
  res.json({ ok: true, problem, testCases: room.testCases });
});

app.post('/api/execute', executeLimiter, async (req: Request, res: Response) => {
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

  const room = await roomStore.getRoom(roomId);
  if (!room) {
    res.status(404).json({ error: 'Room does not exist or has expired.' });
    return;
  }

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
