'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Globe,
  Lock,
  Moon,
  RefreshCw,
  Sun,
  Users,
} from 'lucide-react';
import BrandMark from '@/components/BrandMark';
import {
  API_URL,
  getOrCreateUserProfile,
  getStoredDisplayName,
  saveDisplayName,
} from '@/lib/constants';
import { useTheme } from '@/lib/useTheme';
import { RoomPublicSummary, RoomVisibility } from '@/types/room';

export default function LandingPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();

  const [displayName, setDisplayName] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomDescription, setRoomDescription] = useState('');
  const [visibility, setVisibility] = useState<RoomVisibility>('public');
  const [maxParticipants, setMaxParticipants] = useState(6);
  const [initialProblem, setInitialProblem] = useState('');

  const [joinRoomInput, setJoinRoomInput] = useState('');
  const [publicRooms, setPublicRooms] = useState<RoomPublicSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  const fetchPublicRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/public`);
      if (res.ok) {
        const data = await res.json();
        setPublicRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch {
      // ignore initial offline error
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) setDisplayName(saved);
    fetchPublicRooms();
    const timer = setInterval(fetchPublicRooms, 15000);
    return () => clearInterval(timer);
  }, [fetchPublicRooms]);

  const ensureDisplayName = (): boolean => {
    const trimmed = displayName.trim();
    if (!trimmed) {
      setError('Enter your display name before creating or joining a room.');
      return false;
    }
    saveDisplayName(trimmed);
    setError(null);
    return true;
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureDisplayName() || isCreating) return;

    setIsCreating(true);
    try {
      const profile = getOrCreateUserProfile();
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: roomName.trim() || undefined,
          description: roomDescription.trim() || undefined,
          visibility,
          maxParticipants,
          problemInput: initialProblem.trim() || undefined,
          adminUserId: profile.userId,
          adminName: displayName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.roomId) {
        throw new Error(data.error || 'Failed to create room');
      }
      router.push(`/room/${encodeURIComponent(data.roomId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server.');
      setIsCreating(false);
    }
  };

  const verifyAndEnterRoom = async (rawTarget: string) => {
    if (!ensureDisplayName() || isJoining) return;

    let cleanRoomId = rawTarget.trim();
    if (!cleanRoomId) {
      setError('Enter a Room ID or invite link.');
      return;
    }

    const urlMatch = cleanRoomId.match(/\/room\/([A-Za-z0-9_-]+)/);
    if (urlMatch) {
      cleanRoomId = urlMatch[1];
    }

    setIsJoining(true);
    try {
      const profile = getOrCreateUserProfile();
      const res = await fetch(
        `${API_URL}/api/rooms/${encodeURIComponent(cleanRoomId)}?userId=${encodeURIComponent(
          profile.userId
        )}`
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || `Room "${cleanRoomId}" does not exist or has expired.`);
        setIsJoining(false);
        return;
      }
      const meta = await res.json();
      if (meta.isKicked) {
        setError('You were removed from this room by its host.');
        setIsJoining(false);
        return;
      }
      router.push(`/room/${encodeURIComponent(cleanRoomId)}`);
    } catch {
      setError('Unable to reach server to verify room.');
      setIsJoining(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#0c1016] text-slate-900 dark:text-zinc-100 flex flex-col transition-colors duration-200">
      {/* Architectural Header */}
      <header className="border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0c1016]">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 h-16 flex items-center justify-between">
          <BrandMark />

          <nav className="flex items-center gap-6 text-xs tracking-wide text-slate-600 dark:text-zinc-400">
            <a
              href="#create"
              className="hidden sm:inline hover:text-slate-950 dark:hover:text-zinc-100 transition-colors"
            >
              Create Room
            </a>
            <a
              href="#directory"
              className="hidden sm:inline hover:text-slate-950 dark:hover:text-zinc-100 transition-colors"
            >
              Public Directory
            </a>
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-8 w-8 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 flex items-center justify-center transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5 text-amber-400" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-slate-700" />
              )}
            </button>
          </nav>
        </div>
      </header>

      {/* Editorial Hero Strip with Architectural Hairline Frame */}
      <section className="border-b border-slate-200 dark:border-zinc-800 bg-[#f8fafc] dark:bg-[#10151d]">
        <div className="max-w-7xl mx-auto px-6 lg:px-10 py-12 lg:py-16 relative">
          <div className="border-t border-r border-slate-300 dark:border-zinc-700 pt-8 pr-8 max-w-4xl">
            <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight text-slate-950 dark:text-zinc-50 leading-[1.12]">
              A disciplined workspace for collaborative problem solving.
            </h1>
            <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
              Open a public session for open practice or a private room with host admission control.
              Synchronized editing, algorithmic whiteboarding, live problem loading, and structured
              output comparison in one place.
            </p>
            <div className="mt-6 flex items-center gap-2">
              <span className="h-2.5 w-2.5 bg-[#699cd3]" />
              <span className="h-2.5 w-2.5 bg-slate-300 dark:bg-zinc-700" />
              <span className="h-2.5 w-2.5 bg-slate-200 dark:bg-zinc-800" />
            </div>
          </div>
        </div>
      </section>

      {/* Main Two-Column Architectural Grid */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 lg:px-10">
        {error && (
          <div className="mt-6 px-4 py-3 border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/25 text-xs text-rose-800 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="grid lg:grid-cols-12 border-x border-slate-200 dark:border-zinc-800 min-h-[520px]">
          {/* Left Column: Create Room with Details */}
          <section
            id="create"
            className="lg:col-span-5 p-6 sm:p-8 lg:p-10 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800"
          >
            <div className="mb-6">
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6] dark:text-[#78ace3]">
                01 / Host Session
              </div>
              <h2 className="font-serif text-2xl font-normal text-slate-950 dark:text-zinc-50 mt-1">
                Create a Room
              </h2>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-4">
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                  Your Display Name *
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => {
                    setDisplayName(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. Akshat"
                  maxLength={24}
                  className="w-full px-3 py-2.5 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4a7eb6] transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                  Room Title
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g. Div. 2 Round 911 Practice"
                  maxLength={60}
                  className="w-full px-3 py-2.5 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4a7eb6] transition-colors"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                  Description / Focus (optional)
                </label>
                <input
                  type="text"
                  value={roomDescription}
                  onChange={(e) => setRoomDescription(e.target.value)}
                  placeholder="e.g. Tree DP, stress testing, 1600-2000 rated"
                  maxLength={140}
                  className="w-full px-3 py-2.5 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4a7eb6] transition-colors"
                />
              </div>

              {/* Visibility Selector */}
              <div>
                <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                  Access Control
                </label>
                <div className="grid grid-cols-2 border border-slate-300 dark:border-zinc-700 divide-x divide-slate-300 dark:divide-zinc-700">
                  <button
                    type="button"
                    onClick={() => setVisibility('public')}
                    className={`p-3 text-left transition-colors ${
                      visibility === 'public'
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-slate-950'
                        : 'bg-white dark:bg-[#0c1016] text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Globe className="h-3.5 w-3.5" />
                      Public
                    </div>
                    <div className="text-[11px] opacity-75 mt-0.5">
                      Listed in directory
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisibility('private')}
                    className={`p-3 text-left transition-colors ${
                      visibility === 'private'
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-slate-950'
                        : 'bg-white dark:bg-[#0c1016] text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Lock className="h-3.5 w-3.5" />
                      Private
                    </div>
                    <div className="text-[11px] opacity-75 mt-0.5">
                      Host approves entry
                    </div>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Max Members
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={20}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value) || 6)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm font-mono text-slate-900 dark:text-zinc-100 focus:outline-none focus:border-[#4a7eb6]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Initial Problem (opt.)
                  </label>
                  <input
                    type="text"
                    value={initialProblem}
                    onChange={(e) => setInitialProblem(e.target.value)}
                    placeholder="e.g. 1900A"
                    className="w-full px-3 py-2 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm font-mono text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4a7eb6]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isCreating || isJoining}
                className="w-full mt-2 py-3 px-4 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] disabled:opacity-50 text-white dark:text-slate-950 text-xs font-semibold uppercase tracking-[0.14em] flex items-center justify-between transition-colors"
              >
                <span>{isCreating ? 'Provisioning Room...' : 'Create Workspace'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </section>

          {/* Right Column: Direct Join + Public Directory */}
          <section id="directory" className="lg:col-span-7 flex flex-col">
            {/* Join by ID */}
            <div className="p-6 sm:p-8 lg:px-10 border-b border-slate-200 dark:border-zinc-800">
              <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6] dark:text-[#78ace3]">
                02 / Direct Access
              </div>
              <h2 className="font-serif text-2xl font-normal text-slate-950 dark:text-zinc-50 mt-1 mb-4">
                Join by Room ID or Invite Link
              </h2>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  verifyAndEnterRoom(joinRoomInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={joinRoomInput}
                  onChange={(e) => {
                    setJoinRoomInput(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter 8-char Room ID or paste full room URL"
                  className="flex-1 px-3.5 py-2.5 bg-white dark:bg-[#0c1016] border border-slate-300 dark:border-zinc-700 text-sm font-mono text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#4a7eb6]"
                />
                <button
                  type="submit"
                  disabled={isJoining || isCreating}
                  className="px-5 py-2.5 border border-slate-900 dark:border-zinc-200 bg-transparent hover:bg-slate-900 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-slate-950 disabled:opacity-50 text-xs font-semibold uppercase tracking-wider flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>{isJoining ? 'Checking...' : 'Enter'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>

            {/* Public Rooms Directory */}
            <div className="flex-1 p-6 sm:p-8 lg:px-10 flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6] dark:text-[#78ace3]">
                    03 / Open Sessions
                  </div>
                  <h3 className="font-serif text-xl font-normal text-slate-950 dark:text-zinc-50 mt-0.5">
                    Public Rooms
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={fetchPublicRooms}
                  disabled={loadingRooms}
                  className="px-3 py-1.5 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 text-xs text-slate-600 dark:text-zinc-300 flex items-center gap-1.5 transition-colors"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingRooms ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              {publicRooms.length === 0 ? (
                <div className="flex-1 border border-dashed border-slate-200 dark:border-zinc-800 flex flex-col items-center justify-center p-8 text-center">
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    No public rooms active right now.
                  </p>
                  <p className="text-xs text-slate-400 dark:text-zinc-500 mt-1">
                    Create a public room on the left to list it here for teammates or peers.
                  </p>
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800">
                  {publicRooms.map((room) => (
                    <div
                      key={room.roomId}
                      className="p-4 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#10151d] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2.5">
                          <span className="font-medium text-sm text-slate-900 dark:text-zinc-100 truncate">
                            {room.name}
                          </span>
                          <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500">
                            #{room.roomId}
                          </span>
                          {room.problemId && (
                            <span className="px-1.5 py-0.5 border border-[#699cd3]/40 bg-[#699cd3]/10 text-[10px] font-mono text-[#2c5d94] dark:text-[#78ace3]">
                              {room.problemId}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-3 truncate">
                          <span>Host: {room.adminName}</span>
                          {room.description && (
                            <>
                              <span>·</span>
                              <span className="truncate">{room.description}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-mono text-slate-500 dark:text-zinc-400 flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {room.participantCount}/{room.maxParticipants}
                        </span>
                        <button
                          type="button"
                          onClick={() => verifyAndEnterRoom(room.roomId)}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] text-white dark:text-slate-950 text-xs font-medium transition-colors"
                        >
                          Join
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
