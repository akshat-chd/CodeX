'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  FileEdit,
  Lock,
  PenTool,
  Plus,
} from 'lucide-react';
import {
  API_URL,
  getSocketUrl,
  getOrCreateUserProfile,
  getStoredDisplayName,
  saveDisplayName,
} from '@/lib/constants';
import { useTheme } from '@/lib/useTheme';
import {
  JoinRequest,
  Language,
  ProblemData,
  RoomCheckResponse,
  RoomParticipant,
  RoomStatePayload,
  RoomVisibility,
  TestCase,
  TestExecutionResult,
} from '@/types/room';
import TopNavbar from './TopNavbar';
import ProblemViewer from './ProblemViewer';
import TestCasesPanel from './TestCasesPanel';
import ManualProblemModal from './ManualProblemModal';
import AdminDrawer from './AdminDrawer';
import BrandMark from './BrandMark';

const CollaborativeEditor = dynamic(() => import('./CollaborativeEditor'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center bg-white dark:bg-[#0c1016] text-xs text-slate-400 dark:text-zinc-500">
      Initializing Editor...
    </div>
  ),
});

const WhiteboardPane = dynamic(() => import('./WhiteboardPane'), {
  ssr: false,
  loading: () => (
    <div className="h-full flex items-center justify-center bg-white dark:bg-[#0c1016] text-xs text-slate-400 dark:text-zinc-500">
      Loading Whiteboard...
    </div>
  ),
});

interface RoomWorkspaceProps {
  roomId: string;
}

type RoomAccessState =
  | 'checking'
  | 'needs-name'
  | 'waiting-approval'
  | 'declined'
  | 'kicked'
  | 'full'
  | 'closed'
  | 'not-found'
  | 'ready';

export default function RoomWorkspace({ roomId }: RoomWorkspaceProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [roomStatus, setRoomStatus] = useState<RoomAccessState>('checking');
  const [roomMeta, setRoomMeta] = useState<RoomCheckResponse | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('');

  const [userProfile, setUserProfile] = useState<{
    userId: string;
    name: string;
    color: string;
  } | null>(null);
  const [nameInput, setNameInput] = useState('');

  const [socket, setSocket] = useState<Socket | null>(null);
  const [socketConnected, setSocketConnected] = useState(false);
  const [yjsStatus, setYjsStatus] = useState<'connected' | 'connecting' | 'disconnected'>(
    'connecting'
  );

  // Room metadata & admin state
  const [roomName, setRoomName] = useState(`Room ${roomId}`);
  const [roomDescription, setRoomDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [adminUserId, setAdminUserId] = useState('');
  const [adminName, setAdminName] = useState('Host');
  const [editorLocked, setEditorLocked] = useState(false);
  const [maxParticipants, setMaxParticipants] = useState(8);
  const [pendingRequests, setPendingRequests] = useState<JoinRequest[]>([]);
  const [adminDrawerOpen, setAdminDrawerOpen] = useState(false);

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
    rating?: number;
    tags?: string[];
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const codeGetterRef = useRef<() => string>(() => '');

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3400);
  }, []);

  // 1. Load user identity; if visiting invite link with no display name yet, prompt first
  useEffect(() => {
    const profile = getOrCreateUserProfile();
    setUserProfile(profile);
    const storedName = getStoredDisplayName();
    if (!storedName) {
      setNameInput('');
    }
  }, []);

  // 2. Verify room existence & access status
  useEffect(() => {
    if (!userProfile) return;
    let cancelled = false;
    const storedName = getStoredDisplayName();

    fetch(
      `${API_URL}/api/rooms/${encodeURIComponent(roomId)}?userId=${encodeURIComponent(
        userProfile.userId
      )}`
    )
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setRoomStatus('not-found');
          return;
        }
        const meta: RoomCheckResponse = await res.json();
        if (cancelled) return;
        setRoomMeta(meta);
        if (meta.name) setRoomName(meta.name);
        if (meta.description) setRoomDescription(meta.description);
        if (meta.visibility) setVisibility(meta.visibility);
        if (meta.adminName) setAdminName(meta.adminName);
        if (meta.maxParticipants) setMaxParticipants(meta.maxParticipants);

        if (meta.isKicked) {
          setRoomStatus('kicked');
          setStatusMessage('You were removed from this room by the host.');
          return;
        }
        if (meta.isFull && !meta.isAdmin) {
          setRoomStatus('full');
          setStatusMessage(
            `This room is at full capacity (${meta.maxParticipants} members).`
          );
          return;
        }
        if (!storedName) {
          setRoomStatus('needs-name');
          return;
        }
        setRoomStatus(meta.requiresApproval ? 'waiting-approval' : 'ready');
      })
      .catch(() => {
        if (!cancelled) setRoomStatus('not-found');
      });

    return () => {
      cancelled = true;
    };
  }, [roomId, userProfile]);

  // 3. Connect Socket.IO when ready OR waiting in private lobby
  const shouldConnectSocket =
    Boolean(userProfile) &&
    (roomStatus === 'ready' || roomStatus === 'waiting-approval');

  useEffect(() => {
    if (!userProfile || !shouldConnectSocket) return;

    const sock = io(getSocketUrl(), {
      transports: ['websocket', 'polling'],
    });
    setSocket(sock);

    const emitJoin = () => {
      sock.emit('room:join', {
        roomId,
        userId: userProfile.userId,
        name: userProfile.name,
        color: userProfile.color,
      });
    };

    sock.on('connect', () => {
      setSocketConnected(true);
      emitJoin();
    });

    sock.on('disconnect', () => {
      setSocketConnected(false);
    });

    sock.on('room:not-found', () => {
      setRoomStatus('not-found');
    });

    sock.on('room:approval-required', (info: { name?: string; adminName?: string }) => {
      if (info.name) setRoomName(info.name);
      if (info.adminName) setAdminName(info.adminName);
      setRoomStatus('waiting-approval');
    });

    sock.on('room:join-approved', () => {
      setRoomStatus('ready');
      emitJoin();
      showToast('Host approved your request. Entering room...');
    });

    sock.on('room:join-declined', () => {
      setRoomStatus('declined');
      setStatusMessage('The host declined your request to join this private room.');
    });

    sock.on('room:kicked', ({ reason }: { reason?: string }) => {
      setRoomStatus('kicked');
      setStatusMessage(reason || 'You were removed from this room by the host.');
    });

    sock.on('room:full', ({ maxParticipants: cap }: { maxParticipants: number }) => {
      setRoomStatus('full');
      setStatusMessage(`This room is at capacity (${cap} members).`);
    });

    sock.on('room:closed', ({ reason }: { reason?: string }) => {
      setRoomStatus('closed');
      setStatusMessage(reason || 'This room was closed by the host.');
    });

    sock.on('room:state', (state: RoomStatePayload) => {
      setRoomStatus('ready');
      setRoomName(state.name || `Room ${roomId}`);
      setRoomDescription(state.description || '');
      setVisibility(state.visibility || 'public');
      setAdminUserId(state.adminUserId || '');
      setAdminName(state.adminName || 'Host');
      setEditorLocked(Boolean(state.editorLocked));
      setMaxParticipants(state.maxParticipants || 8);
      setPendingRequests(state.pendingRequests || []);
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

    sock.on('admin:pending-requests', (reqs: JoinRequest[]) => {
      setPendingRequests(Array.isArray(reqs) ? reqs : []);
    });

    sock.on(
      'room:settings-updated',
      (settings: {
        name: string;
        description: string;
        visibility: RoomVisibility;
        adminUserId: string;
        adminName: string;
        editorLocked: boolean;
        maxParticipants: number;
      }) => {
        setRoomName(settings.name);
        setRoomDescription(settings.description);
        setVisibility(settings.visibility);
        setAdminUserId(settings.adminUserId);
        setAdminName(settings.adminName);
        setEditorLocked(settings.editorLocked);
        setMaxParticipants(settings.maxParticipants);
      }
    );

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

    sock.on('whiteboard:cleared', () => {
      setWhiteboardElements([]);
      showToast('Host cleared the whiteboard.');
    });

    return () => {
      sock.disconnect();
      setSocket(null);
      setSocketConnected(false);
    };
  }, [roomId, userProfile, shouldConnectSocket, showToast]);

  const handleSaveJoinName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    saveDisplayName(trimmed);
    setUserProfile((prev) => (prev ? { ...prev, name: trimmed } : prev));
    setRoomStatus(roomMeta?.requiresApproval ? 'waiting-approval' : 'ready');
  };

  const isAdmin = Boolean(userProfile && adminUserId && userProfile.userId === adminUserId);
  const editorReadOnly = !isAdmin && editorLocked;

  const handleLanguageChange = (nextLang: Language) => {
    if (editorReadOnly) return;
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
    if (!userProfile) return;
    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          adminUserId: userProfile.userId,
          adminName: userProfile.name,
        }),
      });
      const data = await res.json();
      if (res.ok && data.roomId) {
        router.push(`/room/${encodeURIComponent(data.roomId)}`);
      }
    } catch {
      showToast('Failed to create a new room');
    }
  };

  // Loading state
  if (!userProfile || roomStatus === 'checking') {
    return (
      <div className="h-screen bg-white dark:bg-[#0c1016] flex items-center justify-center text-xs text-slate-500 dark:text-zinc-400 font-mono">
        VERIFYING ROOM #{roomId}...
      </div>
    );
  }

  // Needs Display Name before entering / requesting entry
  if (roomStatus === 'needs-name') {
    return (
      <div className="h-screen bg-white dark:bg-[#0c1016] text-slate-900 dark:text-zinc-100 flex flex-col">
        <header className="h-16 px-6 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
          <Link href="/">
            <BrandMark />
          </Link>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          <form
            onSubmit={handleSaveJoinName}
            className="w-full max-w-md bg-white dark:bg-[#10151d] border border-slate-300 dark:border-zinc-800 p-8 space-y-5"
          >
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6]">
                {visibility === 'private' ? 'Private Room · Approval Required' : 'Open Room'} · #{roomId}
              </div>
              <h2 className="font-serif text-2xl text-slate-950 dark:text-zinc-50 mt-1">
                {roomName}
              </h2>
              {roomDescription && (
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  {roomDescription}
                </p>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                Your Display Name
              </label>
              <input
                type="text"
                autoFocus
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                placeholder="Enter your name"
                maxLength={24}
                className="w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#4a7eb6]"
              />
            </div>

            <button
              type="submit"
              disabled={!nameInput.trim()}
              className="w-full py-2.5 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold uppercase tracking-wider"
            >
              {roomMeta?.requiresApproval ? 'Request Host Approval →' : 'Enter Workspace →'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Private Room Waiting Lobby
  if (roomStatus === 'waiting-approval') {
    return (
      <div className="h-screen bg-white dark:bg-[#0c1016] text-slate-900 dark:text-zinc-100 flex flex-col">
        <header className="h-16 px-6 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
          <Link href="/">
            <BrandMark />
          </Link>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#10151d] border border-slate-300 dark:border-zinc-800 p-8 space-y-5 text-center">
            <div className="mx-auto h-11 w-11 border border-[#699cd3]/50 bg-[#699cd3]/10 flex items-center justify-center">
              <Lock className="h-5 w-5 text-[#4a7eb6]" />
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6]">
                Private Room · #{roomId}
              </div>
              <h2 className="font-serif text-2xl text-slate-950 dark:text-zinc-50">
                {roomName}
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed pt-1">
                Your request as <strong>{userProfile.name}</strong> has been sent to host{' '}
                <strong>{adminName}</strong>. You will enter automatically once approved.
              </p>
            </div>
            <div className="py-2.5 px-3 border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#0c1016] text-xs font-mono text-slate-600 dark:text-zinc-300 flex items-center justify-center gap-2">
              <Clock className="h-3.5 w-3.5 text-[#4a7eb6] animate-spin" />
              Waiting for host approval...
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Cancel &amp; return home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Blocked / Not Found / Declined / Kicked / Full / Closed states
  if (roomStatus !== 'ready') {
    const titleMap: Record<string, string> = {
      'not-found': 'Room Not Found',
      declined: 'Request Declined',
      kicked: 'Removed from Room',
      full: 'Room at Capacity',
      closed: 'Room Closed',
    };
    return (
      <div className="h-screen bg-white dark:bg-[#0c1016] text-slate-900 dark:text-zinc-100 flex flex-col">
        <header className="h-16 px-6 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
          <Link href="/">
            <BrandMark />
          </Link>
        </header>
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#10151d] border border-slate-300 dark:border-zinc-800 p-8 text-center space-y-4">
            <div className="mx-auto h-11 w-11 border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/20 flex items-center justify-center">
              <AlertCircle className="h-5 w-5 text-rose-500" />
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-slate-400">
                #{roomId}
              </div>
              <h2 className="font-serif text-2xl">{titleMap[roomStatus] || 'Unavailable'}</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                {statusMessage ||
                  'This room does not exist or may have expired due to inactivity.'}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-2">
              <Link
                href="/"
                className="px-4 py-2 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium flex items-center gap-1.5"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Home
              </Link>
              <button
                type="button"
                onClick={handleCreateNewRoom}
                className="px-4 py-2 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] text-white dark:text-slate-950 text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="h-3.5 w-3.5" />
                Create New Room
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-white dark:bg-[#0c1016] text-slate-900 dark:text-zinc-100 overflow-hidden transition-colors duration-200">
      <TopNavbar
        roomId={roomId}
        roomName={roomName}
        visibility={visibility}
        isAdmin={isAdmin}
        pendingCount={pendingRequests.length}
        socket={socket}
        socketConnected={socketConnected}
        yjsStatus={yjsStatus}
        participants={participants}
        selfUserId={userProfile.userId}
        isFetchingProblem={isFetchingProblem}
        theme={theme}
        onToggleTheme={toggleTheme}
        onOpenAdminDrawer={() => setAdminDrawerOpen(true)}
        onFetchProblem={handleFetchProblem}
        onToast={showToast}
      />

      <div className="flex-1 min-h-0">
        <PanelGroup direction="horizontal" autoSaveId="cfcollab-horizontal-layout">
          {/* Left Pane (40% default): Problem | Whiteboard */}
          <Panel
            defaultSize={40}
            minSize={24}
            className="flex flex-col min-w-0 bg-white dark:bg-[#0c1016] transition-colors duration-200"
          >
            <div className="h-11 px-3 border-b border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-[#10151d] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setLeftTab('problem')}
                  className={`h-7 px-3 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    leftTab === 'problem'
                      ? 'bg-white dark:bg-zinc-800 text-slate-950 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#4a7eb6]" />
                  Problem
                </button>
                <button
                  type="button"
                  onClick={() => setLeftTab('whiteboard')}
                  className={`h-7 px-3 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    leftTab === 'whiteboard'
                      ? 'bg-white dark:bg-zinc-800 text-slate-950 dark:text-zinc-100 border border-slate-300 dark:border-zinc-700'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5 text-[#4a7eb6]" />
                  Whiteboard
                </button>
              </div>

              {leftTab === 'problem' && (
                <div className="flex items-center gap-2">
                  {problem && (
                    <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 truncate max-w-[100px]">
                      {problem.problemId}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setCloudflareWarning(null);
                      setManualTarget(null);
                      setManualModalOpen(true);
                    }}
                    className="h-7 px-2.5 bg-white dark:bg-zinc-900 hover:bg-slate-100 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    title={problem ? 'Edit or replace loaded problem' : 'Load or enter a problem manually'}
                  >
                    <FileEdit className="h-3 w-3 text-[#4a7eb6]" />
                    <span>{problem ? 'Edit / Replace' : 'Manual Load'}</span>
                  </button>
                </div>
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

          <PanelResizeHandle className="w-1 bg-slate-200 dark:bg-zinc-800 hover:bg-[#4a7eb6] active:bg-[#4a7eb6] transition-colors cursor-col-resize" />

          {/* Right Pane (60% default): Editor (65%) + Test Cases (35%) */}
          <Panel defaultSize={60} minSize={34} className="min-w-0">
            <PanelGroup direction="vertical" autoSaveId="cfcollab-vertical-layout">
              <Panel defaultSize={65} minSize={28} className="min-h-0">
                <CollaborativeEditor
                  roomId={roomId}
                  userId={userProfile.userId}
                  language={language}
                  readOnly={editorReadOnly}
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

              <PanelResizeHandle className="h-1 bg-slate-200 dark:bg-zinc-800 hover:bg-[#4a7eb6] active:bg-[#4a7eb6] transition-colors cursor-row-resize" />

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

      {/* Host Controls & Members Drawer */}
      <AdminDrawer
        isOpen={adminDrawerOpen}
        onClose={() => setAdminDrawerOpen(false)}
        roomId={roomId}
        roomName={roomName}
        roomDescription={roomDescription}
        visibility={visibility}
        adminUserId={adminUserId}
        adminName={adminName}
        selfUserId={userProfile.userId}
        editorLocked={editorLocked}
        maxParticipants={maxParticipants}
        participants={participants}
        pendingRequests={pendingRequests}
        onApproveJoin={(targetUserId) =>
          socket?.emit('admin:approve-join', { roomId, targetUserId })
        }
        onDeclineJoin={(targetUserId) =>
          socket?.emit('admin:decline-join', { roomId, targetUserId })
        }
        onKickParticipant={(targetUserId) =>
          socket?.emit('admin:kick', { roomId, targetUserId })
        }
        onTransferAdmin={(targetUserId) =>
          socket?.emit('admin:transfer', { roomId, targetUserId })
        }
        onUpdateSettings={(patch) =>
          socket?.emit('admin:update-settings', { roomId, ...patch })
        }
        onClearWhiteboard={() =>
          socket?.emit('admin:clear-whiteboard', { roomId })
        }
        onCloseRoom={() => socket?.emit('admin:close-room', { roomId })}
      />

      {/* Non-blocking Join Request Banner for Host */}
      {isAdmin && pendingRequests.length > 0 && !adminDrawerOpen && (
        <div className="fixed bottom-4 left-4 z-40 max-w-sm bg-white dark:bg-[#10151d] border border-[#4a7eb6] shadow-xl p-3.5 space-y-2.5">
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#4a7eb6]">
            Private Room Request ({pendingRequests.length})
          </div>
          {pendingRequests.slice(0, 2).map((req) => (
            <div key={req.userId} className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium truncate">
                <strong>{req.name}</strong> wants to join
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    socket?.emit('admin:approve-join', { roomId, targetUserId: req.userId })
                  }
                  className="px-2.5 py-1 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] text-white dark:text-slate-950 text-[11px] font-medium flex items-center gap-1"
                >
                  <Check className="h-3 w-3" />
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() =>
                    socket?.emit('admin:decline-join', { roomId, targetUserId: req.userId })
                  }
                  className="px-2 py-1 border border-slate-300 dark:border-zinc-700 text-[11px] text-rose-600 dark:text-rose-400"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Cloudflare Fallback / Manual Problem Modal */}
      <ManualProblemModal
        isOpen={manualModalOpen}
        roomId={roomId}
        cloudflareWarning={cloudflareWarning}
        currentProblem={problem}
        initialTarget={manualTarget}
        onClose={() => setManualModalOpen(false)}
        onSaved={() => showToast('Problem synced to room.')}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-4 py-2.5 bg-white dark:bg-[#10151d] border border-slate-300 dark:border-zinc-700 shadow-lg text-xs font-medium text-slate-900 dark:text-zinc-100 flex items-center gap-2">
          <span className="h-2 w-2 bg-[#4a7eb6] shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
