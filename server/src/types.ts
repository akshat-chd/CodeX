export type Language = 'cpp' | 'python' | 'java';

export type RoomVisibility = 'public' | 'private';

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
  rating?: number;
  tags?: string[];
  statementHtml: string;
  inputSpecHtml?: string;
  outputSpecHtml?: string;
  noteHtml?: string;
  sampleTests: TestCase[];
  source: 'codeforces' | 'manual' | 'extension' | 'cache';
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
  isAdmin: boolean;
}

export interface JoinRequest {
  userId: string;
  socketId: string;
  name: string;
  color: string;
  requestedAt: number;
}

export interface RoomPublicSummary {
  roomId: string;
  name: string;
  description: string;
  adminName: string;
  participantCount: number;
  maxParticipants: number;
  problemId?: string;
  problemTitle?: string;
  createdAt: number;
}

export interface RoomState {
  roomId: string;
  name: string;
  description: string;
  visibility: RoomVisibility;
  adminUserId: string;
  adminName: string;
  approvedUserIds: string[];
  pendingRequests: JoinRequest[];
  kickedUserIds: string[];
  editorLocked: boolean;
  maxParticipants: number;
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
