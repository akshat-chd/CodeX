'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { AlertCircle, ArrowLeft, BookOpen, PenTool, Plus, Sparkles } from 'lucide-react';
import {
  API_URL,
  getSocketUrl,
  getOrCreateUserProfile,
  getStoredDisplayName,
  saveDisplayName,
} from '@/lib/constants';
import { useTheme } from '@/lib/useTheme';
import {
  Language,
  ProblemData,
  RoomParticipant,
  RoomStatePayload,
  TestCase,
  TestExecutionResult,
} from '@/types/room';
import TopNavbar from './TopNavbar';
import ProblemViewer from './ProblemViewer';
import TestCasesPanel from './TestCasesPanel';
import ManualProblemModal from './ManualProblemModal';

const CollaborativeEditor = dynamic(() => import('./CollaborativeEditor'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center bg-white dark:bg-[#0d1015] text-xs text-slate-400 dark:text-zinc-500">
      Initializing Monaco Editor...
    </div>
  ),
});

const WhiteboardPane = dynamic(() => import('./WhiteboardPane'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center bg-white dark:bg-[#0d1015] text-xs text-slate-400 dark:text-zinc-500">
      Loading Excalidraw Whiteboard...
    </div>
  ),
});

interface RoomWorkspaceProps {
  roomId: string;
}

export default function RoomWorkspace({ roomId }: RoomWorkspaceProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [roomStatus, setRoomStatus] = useState<'checking' | 'ready' | 'not-found'>('checking');
  const [userProfile, setUserProfile] = useState<{
    userId: string;
    name: string;
    color: string;
  } | null>(null);
  const [needsNamePrompt, setNeedsNamePrompt] = useState(false);
  const [nameInput, setNameInput] = useState('');

  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [yjsStatus, setYjsStatus] = useState<'connected' | 'connecting' | 'disconnected'>(
    'connecting'
  );

  const [leftTab, setLeftTab] = useState<'problem' | 'whiteboard'>('problem');
  const [problem, setProblem] = useState<ProblemData | null>(null);
  const [isFetchingProblem, setIsFetchingProblem] = useState(false);
  const [language, setLanguage] = useState<Language>('cpp');
  const [testCases, setTestCases] = useState<TestCase[]>([]);
  const [executionResults, setExecutionResults] = useState<
    Record<string, TestExecutionResult>
  >({});
  const [compilerError, setCompilerError] = useState<string | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [whiteboardElements, setWhiteboardElements] = useState<Record<string, unknown>[]>(
    []
  );

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [cloudflareWarning, setCloudflareWarning] = useState<string | null>(null);
  const [manualTarget, setManualTarget] = useState<{
    contestId?: string;
    index?: string;
    problemId?: string;
    url?: string;
    title?: string;
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeGetterRef = useRef<() => string>(() => '');

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  useEffect(() => {
    const profile = getOrCreateUserProfile();
    const storedName = getStoredDisplayName();
    if (!storedName) {
      setNeedsNamePrompt(true);
      setNameInput('');
    }
    setUserProfile(profile);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRoomStatus('checking');
    fetch(`${API_URL}/api/rooms/${encodeURIComponent(roomId)}`)
      .then((res) => {
        if (cancelled) return;
        setRoomStatus(res.ok ? 'ready' : 'not-found');
      })
      .catch(() => {
        if (!cancelled) setRoomStatus('not-found');
      });
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  useEffect(() => {
    if (!userProfile || roomStatus !== 'ready') return;

    const sock = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
    });
    setSocket(sock);

    sock.on('connect', () => {
      setSocketConnected(true);
      sock.emit('room:join', {
        roomId,
        userId: userProfile.userId,
        name: userProfile.name,
        color: userProfile.color,
      });
    });

    sock.on('room:not-found', () => {
      setRoomStatus('not-found');
    });

    sock.on('disconnect', () => {
      setSocketConnected(false);
    });

    sock.on('room:state', (state: RoomStatePayload) => {
      setProblem(state.problem);
      setLanguage(state.language || 'cpp');
      setTestCases(state.testCases || []);
      setExecutionResults(state.executionResults || {});
      setCompilerError(state.compilerError || null);
      setIsExecuting(Boolean(state.isExecuting));
      setWhiteboardElements(state.whiteboardElements || []);
      setParticipants(state.participants || []);
    });

    sock.on('room:participants', (list: RoomParticipant[]) => {
      setParticipants(list);
    });

    sock.on('code:language-change', ({ language: nextLang }: { language: Language }) => {
      setLanguage(nextLang);
    });

    sock.on('problem:updated', (nextProblem: ProblemData) => {
      setProblem(nextProblem);
      setLeftTab('problem');
      showToast(`Loaded problem: ${nextProblem.title}`);
    });

    sock.on('tests:updated', (nextTests: TestCase[]) => {
      setTestCases(nextTests);
    });

    sock.on('tests:executing', () => {
      setIsExecuting(true);
    });

    sock.on(
      'tests:results',
      ({
        results,
        compilerError: nextCompileErr,
        isExecuting: nextExecuting,
      }: {
        results: Record<string, TestExecutionResult>;
        compilerError: string | null;
        isExecuting: boolean;
      }) => {
        setExecutionResults(results || {});
        setCompilerError(nextCompileErr || null);
        setIsExecuting(Boolean(nextExecuting));
      }
    );

    sock.on(
      'whiteboard:update',
      ({ elements }: { elements: Record<string, unknown>[] }) => {
        if (!Array.isArray(elements)) return;
        setWhiteboardElements((prev) => {
          const map = new Map<string, Record<string, unknown>>();
          for (const el of prev) {
            if (typeof el.id === 'string') map.set(el.id, el);
          }
          for (const el of elements) {
            if (typeof el.id === 'string') map.set(el.id, el);
          }
          return Array.from(map.values());
        });
      }
    );

    return () => {
      sock.disconnect();
      setSocket(null);
      setSocketConnected(false);
    };
  }, [roomId, userProfile, roomStatus, showToast]);

  const handleSaveJoinName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    saveDisplayName(trimmed);
    setUserProfile((prev) => (prev ? { ...prev, name: trimmed } : prev));
    setNeedsNamePrompt(false);
  };

  const handleLanguageChange = (nextLang: Language) => {
    setLanguage(nextLang);
    socket?.emit('code:language-change', { roomId, language: nextLang });
  };

  const handleFetchProblem = async (input: string) => {
    setIsFetchingProblem(true);
    setLeftTab('problem');
    try {
      const res = await fetch(`${API_URL}/api/problem/fetch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input, roomId }),
      });

      const data = await res.json();

      if (res.status === 403 || data.blocked) {
        setCloudflareWarning(data.message || 'Cloudflare blocked direct scraping.');
        setManualTarget(data.target || null);
        setManualModalOpen(true);
        return;
      }

      if (!res.ok) {
        showToast(data.error || 'Could not load problem');
        return;
      }

      if (data.problem) {
        setProblem(data.problem);
      }
    } catch {
      showToast('Network error while fetching problem');
    } finally {
      setIsFetchingProblem(false);
    }
  };

  const handleAddCustomTest = () => {
    const customCount = testCases.filter((t) => !t.isSample).length + 1;
    const newTest: TestCase = {
      id: `custom-${Date.now().toString(36)}`,
      name: `Custom ${customCount}`,
      input: '',
      expectedOutput: '',
      isSample: false,
    };
    socket?.emit('tests:add', { roomId, testCase: newTest });
  };

  const handleUpdateTest = (updated: TestCase) => {
    setTestCases((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    socket?.emit('tests:update', { roomId, testCase: updated });
  };

  const handleDeleteTest = (testId: string) => {
    socket?.emit('tests:delete', { roomId, testId });
  };

  const executeTests = async (testIds?: string[]) => {
    if (isExecuting) return;
    const code = codeGetterRef.current();
    if (!code.trim()) {
      showToast('Editor is empty. Write some code before running tests.');
      return;
    }

    setIsExecuting(true);
    try {
      const res = await fetch(`${API_URL}/api/execute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId,
          language,
          code,
          testIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Execution failed');
        setIsExecuting(false);
      }
    } catch {
      showToast('Failed to reach execution server');
      setIsExecuting(false);
    }
  };

  const handleCreateNewRoom = async () => {
    try {
      const res = await fetch(`${API_URL}/api/rooms`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.roomId) {
        router.push(`/room/${encodeURIComponent(data.roomId)}`);
      }
    } catch {
      showToast('Failed to create a new room');
    }
  };

  if (!userProfile || roomStatus === 'checking') {
    return (
      <div className="h-screen bg-slate-50 dark:bg-[#0d1015] flex items-center justify-center text-xs text-slate-400 dark:text-zinc-400">
        Verifying room...
      </div>
    );
  }

  if (roomStatus === 'not-found') {
    return (
      <div className="h-screen bg-slate-50 dark:bg-[#0d1015] text-slate-900 dark:text-zinc-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 shadow-xl text-center space-y-4">
          <div className="mx-auto h-11 w-11 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-center justify-center">
            <AlertCircle className="h-5 w-5 text-rose-500" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold">Room Not Found</h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
              Room <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-900 font-mono text-rose-500">{roomId}</code>{' '}
              does not exist or expired due to inactivity. Ask your teammate for a valid invite link or create a new room.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <Link
              href="/"
              className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-slate-200 dark:border-zinc-700 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Home
            </Link>
            <button
              type="button"
              onClick={handleCreateNewRoom}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Create New Room
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-50 dark:bg-[#0d1015] text-slate-900 dark:text-zinc-100 overflow-hidden transition-colors duration-200">
      <TopNavbar
        roomId={roomId}
        socket={socket}
        socketConnected={socketConnected}
        yjsStatus={yjsStatus}
        participants={participants}
        selfUserId={userProfile.userId}
        isFetchingProblem={isFetchingProblem}
        theme={theme}
        onToggleTheme={toggleTheme}
        onFetchProblem={handleFetchProblem}
        onToast={showToast}
      />

      <div className="flex-1 min-h-0">
        <PanelGroup direction="horizontal" autoSaveId="cfcollab-horizontal-layout">
          {/* Left Pane (40% default): Problem | Whiteboard */}
          <Panel
            defaultSize={40}
            minSize={24}
            className="flex flex-col min-w-0 bg-white dark:bg-[#0d1015] transition-colors duration-200"
          >
            <div className="h-11 px-3 border-b border-slate-200 dark:border-zinc-800/80 bg-slate-50/80 dark:bg-[#11141a] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLeftTab('problem')}
                  className={`h-7 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    leftTab === 'problem'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 shadow-sm'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5 text-emerald-500" />
                  Problem
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab('whiteboard')}
                  className={`h-7 px-3 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    leftTab === 'whiteboard'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-700 shadow-sm'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200 hover:bg-slate-200/50 dark:hover:bg-zinc-800/50'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5 text-sky-500" />
                  Whiteboard
                </button>
              </div>

              {problem && leftTab === 'problem' && (
                <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 truncate max-w-[140px]">
                  {problem.problemId}
                </span>
              )}
            </div>

            <div className="flex-1 min-h-0 relative">
              {leftTab === 'problem' ? (
                <ProblemViewer
                  roomId={roomId}
                  problem={problem}
                  isLoading={isFetchingProblem}
                  onQuickLoad={handleFetchProblem}
                  onOpenManualModal={() => {
                    setCloudflareWarning(null);
                    setManualTarget(null);
                    setManualModalOpen(true);
                  }}
                />
              ) : (
                <WhiteboardPane
                  roomId={roomId}
                  socket={socket}
                  theme={theme}
                  initialElements={whiteboardElements}
                />
              )}
            </div>
          </Panel>

          <PanelResizeHandle className="w-1 bg-slate-200/80 dark:bg-zinc-800/70 hover:bg-emerald-500/70 active:bg-emerald-500 transition-colors cursor-col-resize" />

          {/* Right Pane (60% default): Editor (65%) + Test Cases (35%) */}
          <Panel defaultSize={60} minSize={34} className="min-w-0">
            <PanelGroup direction="vertical" autoSaveId="cfcollab-vertical-layout">
              <Panel defaultSize={65} minSize={28} className="min-h-0">
                <CollaborativeEditor
                  roomId={roomId}
                  language={language}
                  theme={theme}
                  onLanguageChange={handleLanguageChange}
                  userName={userProfile.name}
                  userColor={userProfile.color}
                  contestId={problem?.contestId}
                  problemId={problem?.problemId}
                  isExecuting={isExecuting}
                  onRunAll={() => executeTests()}
                  onCodeGetterReady={(getter) => {
                    codeGetterRef.current = getter;
                  }}
                  onYjsStatusChange={setYjsStatus}
                  onToast={showToast}
                />
              </Panel>

              <PanelResizeHandle className="h-1 bg-slate-200/80 dark:bg-zinc-800/70 hover:bg-emerald-500/70 active:bg-emerald-500 transition-colors cursor-row-resize" />

              <Panel defaultSize={35} minSize={20} className="min-h-0">
                <TestCasesPanel
                  testCases={testCases}
                  executionResults={executionResults}
                  compilerError={compilerError}
                  isExecuting={isExecuting}
                  onAddTest={handleAddCustomTest}
                  onUpdateTest={handleUpdateTest}
                  onDeleteTest={handleDeleteTest}
                  onRunSingle={(testId) => executeTests([testId])}
                />
              </Panel>
            </PanelGroup>
          </Panel>
        </PanelGroup>
      </div>

      {/* Display Name Prompt for Direct Invite Links */}
      {needsNamePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSaveJoinName}
            className="w-full max-w-sm bg-white dark:bg-[#141820] border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Join Room <span className="font-mono text-emerald-600 dark:text-emerald-400">{roomId}</span>
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Enter your display name so teammates see your cursor and voice badge.
            </p>
            <input
              type="text"
              autoFocus
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Your display name"
              maxLength={24}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={!nameInput.trim()}
              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-zinc-950 font-semibold text-xs transition-colors"
            >
              Enter Workspace
            </button>
          </form>
        </div>
      )}

      {/* Cloudflare Fallback / Manual Problem Modal */}
      <ManualProblemModal
        isOpen={manualModalOpen}
        roomId={roomId}
        cloudflareWarning={cloudflareWarning}
        initialTarget={manualTarget}
        onClose={() => setManualModalOpen(false)}
        onSaved={() => showToast('Problem synced to room!')}
      />

      {/* Calm Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-xl bg-white dark:bg-[#141820] border border-emerald-200 dark:border-emerald-500/40 shadow-lg text-xs font-medium text-slate-800 dark:text-zinc-100 flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
