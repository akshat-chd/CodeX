'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Code2,
  Mic,
  Moon,
  PenTool,
  Play,
  Plus,
  Sun,
  Terminal,
  Users,
} from 'lucide-react';
import {
  API_URL,
  getStoredDisplayName,
  saveDisplayName,
} from '@/lib/constants';
import { useTheme } from '@/lib/useTheme';

export default function LandingPage() {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const [displayName, setDisplayName] = useState('');
  const [joinRoomInput, setJoinRoomInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isJoining, setIsJoining] = useState(false);

  useEffect(() => {
    const saved = getStoredDisplayName();
    if (saved) {
      setDisplayName(saved);
    }
  }, []);

  const ensureDisplayName = (): boolean => {
    const trimmed = displayName.trim();
    if (!trimmed) {
      setError('Please enter your display name first.');
      return false;
    }
    saveDisplayName(trimmed);
    setError(null);
    return true;
  };

  const handleCreateRoom = async () => {
    if (!ensureDisplayName() || isCreating) return;
    setIsCreating(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (!res.ok || !data.roomId) {
        throw new Error(data.error || 'Failed to create room');
      }
      router.push(`/room/${encodeURIComponent(data.roomId)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach server to create room.');
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureDisplayName() || isJoining) return;

    let cleanRoomId = joinRoomInput.trim();
    if (!cleanRoomId) {
      setError('Please enter a Room ID or invite link to join.');
      return;
    }

    const urlMatch = cleanRoomId.match(/\/room\/([A-Za-z0-9_-]+)/);
    if (urlMatch) {
      cleanRoomId = urlMatch[1];
    }

    setIsJoining(true);
    try {
      const res = await fetch(`${API_URL}/api/rooms/${encodeURIComponent(cleanRoomId)}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          data.error || `Room "${cleanRoomId}" does not exist or has expired.`
        );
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
    <div className="min-h-screen bg-slate-50 dark:bg-[#0d1015] text-slate-900 dark:text-zinc-100 flex flex-col transition-colors duration-200">
      {/* Header */}
      <header className="border-b border-slate-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-[#11141a]/80 backdrop-blur">
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center">
              <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <span className="font-semibold tracking-tight text-base">
              CF<span className="text-emerald-600 dark:text-emerald-400">Collab</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
              Real-time Competitive Programming Studio
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 flex items-center justify-center transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-slate-600" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Hero + Room Entry */}
      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid lg:grid-cols-2 gap-10 items-center">
          {/* Left Pitch */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-xs text-slate-600 dark:text-zinc-300 shadow-sm">
              <Terminal className="h-3.5 w-3.5 text-emerald-500" />
              Built for pair programming &amp; ICPC teams
            </div>

            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 leading-[1.12]">
              Solve Codeforces <br />
              <span className="text-emerald-600 dark:text-emerald-400">
                together in real time.
              </span>
            </h1>

            <p className="text-slate-600 dark:text-zinc-400 text-base leading-relaxed max-w-lg">
              Load any Codeforces problem, edit C++, Python, or Java together with live cursors,
              sketch graphs on a shared Excalidraw board, talk over WebRTC voice, and run tests
              with a clean side-by-side diff viewer.
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800/90 flex items-start gap-3 shadow-sm">
                <Users className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                    Yjs Monaco Sync
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-500 mt-0.5">
                    Live peer cursors &amp; labels
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800/90 flex items-start gap-3 shadow-sm">
                <PenTool className="h-4 w-4 text-sky-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                    Shared Whiteboard
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-500 mt-0.5">
                    Excalidraw trees &amp; DP tables
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800/90 flex items-start gap-3 shadow-sm">
                <Play className="h-4 w-4 text-amber-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                    Runner &amp; Diff Viewer
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-500 mt-0.5">
                    AC/WA/TLE/CE + char diff
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800/90 flex items-start gap-3 shadow-sm">
                <Mic className="h-4 w-4 text-rose-500 mt-0.5 shrink-0" />
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                    Built-in Voice Room
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-500 mt-0.5">
                    WebRTC audio + speaker ring
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Card */}
          <div className="bg-white dark:bg-[#11141a] border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 shadow-xl space-y-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Enter a Workspace
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                Your display name is saved locally and shown on your live cursor.
              </p>
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label
                htmlFor="display-name"
                className="block text-xs font-medium text-slate-600 dark:text-zinc-300 uppercase tracking-wider"
              >
                Display Name
              </label>
              <input
                id="display-name"
                type="text"
                value={displayName}
                onChange={(e) => {
                  setDisplayName(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. tourist, Benq, Akshat..."
                maxLength={24}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
              />
            </div>

            <button
              type="button"
              onClick={handleCreateRoom}
              disabled={isCreating || isJoining}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 disabled:opacity-50 text-white dark:text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              <Plus className="h-4 w-4" />
              {isCreating ? 'Creating Room...' : 'Create New Room'}
            </button>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-slate-200 dark:border-zinc-800" />
              <span className="shrink mx-3 text-xs text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
                or join existing
              </span>
              <div className="flex-grow border-t border-slate-200 dark:border-zinc-800" />
            </div>

            <form onSubmit={handleJoinRoom} className="flex gap-2">
              <input
                type="text"
                value={joinRoomInput}
                onChange={(e) => {
                  setJoinRoomInput(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Room ID or invite URL"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-sm font-mono text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500 transition-colors"
              />
              <button
                type="submit"
                disabled={isJoining || isCreating}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 disabled:opacity-50 text-slate-800 dark:text-zinc-100 text-sm font-medium flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-zinc-700"
              >
                {isJoining ? 'Checking...' : 'Join'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
