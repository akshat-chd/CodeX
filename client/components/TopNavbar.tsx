'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { Socket } from 'socket.io-client';
import {
  Check,
  Code2,
  Link2,
  MicOff,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import { ThemeMode } from '@/lib/useTheme';
import { RoomParticipant } from '@/types/room';

const VoiceControls = dynamic(() => import('./VoiceControls'), { ssr: false });

interface TopNavbarProps {
  roomId: string;
  socket: Socket | null;
  socketConnected: boolean;
  yjsStatus: 'connected' | 'connecting' | 'disconnected';
  participants: RoomParticipant[];
  selfUserId: string;
  isFetchingProblem: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onFetchProblem: (input: string) => void;
  onToast: (message: string) => void;
}

export default function TopNavbar({
  roomId,
  socket,
  socketConnected,
  yjsStatus,
  participants,
  selfUserId,
  isFetchingProblem,
  theme,
  onToggleTheme,
  onFetchProblem,
  onToast,
}: TopNavbarProps) {
  const [problemInput, setProblemInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [speakingUsers, setSpeakingUsers] = useState<Set<string>>(new Set());

  const handleCopyInvite = async () => {
    const inviteUrl = `${window.location.origin}/room/${roomId}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedInvite(true);
      onToast('Invite link copied to clipboard!');
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      onToast(`Room URL: ${inviteUrl}`);
    }
  };

  const handleProblemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!problemInput.trim() || isFetchingProblem) return;
    onFetchProblem(problemInput.trim());
  };

  const isFullyConnected = socketConnected && yjsStatus === 'connected';

  return (
    <header className="h-13 px-3.5 py-2 border-b border-slate-200 dark:border-zinc-800/80 bg-white/95 dark:bg-[#11141a]/95 backdrop-blur flex items-center justify-between gap-3 shrink-0 transition-colors duration-200">
      {/* Left: Logo + Room Pill + Subtle Sync Dot */}
      <div className="flex items-center gap-2.5 shrink-0">
        <Link
          href="/"
          className="flex items-center gap-2 hover:opacity-85 transition-opacity"
          title="Back to CFCollab home"
        >
          <div className="h-7 w-7 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 flex items-center justify-center">
            <Code2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <span className="font-semibold text-sm tracking-tight hidden md:inline text-slate-900 dark:text-zinc-100">
            CF<span className="text-emerald-600 dark:text-emerald-400">Collab</span>
          </span>
        </Link>

        <div className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-slate-100/80 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <span
            title={`Socket: ${socketConnected ? 'connected' : 'disconnected'} | Editor sync: ${yjsStatus}`}
            className={`h-2 w-2 rounded-full shrink-0 ${
              isFullyConnected ? 'bg-emerald-500' : 'bg-amber-400 animate-pulse'
            }`}
          />
          <span className="text-xs font-mono font-medium text-slate-700 dark:text-zinc-200">
            {roomId}
          </span>
          <button
            type="button"
            onClick={handleCopyInvite}
            title="Copy Invite Link"
            className="ml-0.5 px-1.5 py-0.5 rounded-md bg-white dark:bg-zinc-800 hover:bg-slate-200/70 dark:hover:bg-zinc-700 border border-slate-200/80 dark:border-zinc-700/80 text-[11px] text-slate-600 dark:text-zinc-300 flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            {copiedInvite ? (
              <Check className="h-3 w-3 text-emerald-500" />
            ) : (
              <Link2 className="h-3 w-3 opacity-70" />
            )}
            <span className="hidden lg:inline">{copiedInvite ? 'Copied' : 'Invite'}</span>
          </button>
        </div>
      </div>

      {/* Center: Calm Problem Loader */}
      <form
        onSubmit={handleProblemSubmit}
        className="flex-1 max-w-md flex items-center gap-1.5"
      >
        <div className="relative flex-1">
          <Search className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={problemInput}
            onChange={(e) => setProblemInput(e.target.value)}
            placeholder="Problem ID or URL (e.g. 1900A)..."
            className="w-full h-8 pl-8 pr-3 rounded-lg bg-slate-100/80 dark:bg-zinc-900/90 border border-slate-200 dark:border-zinc-800 text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:bg-white dark:focus:bg-zinc-900 focus:border-emerald-500 transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={isFetchingProblem || !problemInput.trim()}
          className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 disabled:opacity-50 border border-slate-200 dark:border-zinc-700/80 text-xs font-medium text-slate-700 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors"
        >
          {isFetchingProblem ? 'Loading...' : 'Load'}
        </button>
      </form>

      {/* Right: Voice + Theme Toggle + Active Avatars */}
      <div className="flex items-center gap-2 shrink-0">
        <VoiceControls
          roomId={roomId}
          socket={socket}
          participants={participants}
          selfUserId={selfUserId}
          onSpeakingUsersChange={setSpeakingUsers}
          onToast={onToast}
        />

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0 transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-600" />
          )}
        </button>

        {/* Active Participants */}
        <div className="flex items-center gap-1" title="Active participants in room">
          {participants.slice(0, 4).map((p) => {
            const isSpeaking = speakingUsers.has(p.userId);
            const initials = p.name.slice(0, 2).toUpperCase();
            return (
              <div
                key={p.userId}
                title={`${p.name}${p.userId === selfUserId ? ' (you)' : ''}${
                  p.inVoice ? (p.muted ? ' • In voice (muted)' : ' • In voice') : ''
                }`}
                className={`relative h-7 px-1.5 rounded-full flex items-center gap-1.5 text-[11px] font-medium border bg-slate-50 dark:bg-zinc-900 transition-all ${
                  isSpeaking
                    ? 'ring-2 ring-emerald-400 border-emerald-400'
                    : 'border-slate-200 dark:border-zinc-800'
                }`}
              >
                <span
                  className="h-4 w-4 rounded-full flex items-center justify-center text-[9px] font-bold text-zinc-950 shrink-0"
                  style={{ backgroundColor: p.color }}
                >
                  {initials}
                </span>
                <span className="hidden 2xl:inline max-w-[72px] truncate text-slate-700 dark:text-zinc-200 pr-1">
                  {p.name}
                </span>
                {p.inVoice && p.muted && (
                  <MicOff className="h-2.5 w-2.5 text-rose-500 shrink-0" />
                )}
              </div>
            );
          })}
          {participants.length > 4 && (
            <span className="h-7 px-2 rounded-full bg-slate-100 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-[11px] text-slate-600 dark:text-zinc-300 flex items-center">
              +{participants.length - 4}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
