'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Socket } from 'socket.io-client';
import {
  ArrowLeft,
  Check,
  Globe,
  Link2,
  Lock,
  Moon,
  Search,
  Shield,
  Sun,
  Zap,
} from 'lucide-react';
import { API_URL, copyToClipboard } from '@/lib/constants';
import { ThemeMode } from '@/lib/useTheme';
import { RoomParticipant, RoomVisibility } from '@/types/room';
import BrandMark from './BrandMark';

interface SearchResultItem {
  contestId: string;
  index: string;
  problemId: string;
  title: string;
  rating?: number;
  cached: boolean;
}

interface TopNavbarProps {
  roomId: string;
  roomName: string;
  visibility: RoomVisibility;
  isAdmin: boolean;
  pendingCount: number;
  socket: Socket | null;
  socketConnected: boolean;
  yjsStatus: 'connected' | 'connecting' | 'disconnected';
  participants: RoomParticipant[];
  selfUserId: string;
  isFetchingProblem: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAdminDrawer: () => void;
  onFetchProblem: (input: string) => void;
  onToast: (message: string) => void;
}

export default function TopNavbar({
  roomId,
  roomName,
  visibility,
  isAdmin,
  pendingCount,
  socket,
  socketConnected,
  yjsStatus,
  participants,
  selfUserId,
  isFetchingProblem,
  theme,
  onToggleTheme,
  onOpenAdminDrawer,
  onFetchProblem,
  onToast,
}: TopNavbarProps) {
  const router = useRouter();
  const [problemInput, setProblemInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchBoxRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    const q = problemInput.trim();
    if (q.length < 2 || q.startsWith('http://') || q.startsWith('https://')) {
      setSearchResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `${API_URL}/api/problem/search?q=${encodeURIComponent(q)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: SearchResultItem[] };
        setSearchResults(Array.isArray(data.results) ? data.results : []);
      } catch {
        // Ignore abort / network errors for background autocomplete
      }
    }, 180);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [problemInput]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleBack = () => {
    try {
      socket?.disconnect();
    } catch {
      // ignore disconnect errors during navigation
    }
    router.push('/');
  };

  const handleCopyInvite = async () => {
    const inviteUrl = `${window.location.origin}/room/${roomId}`;
    const ok = await copyToClipboard(inviteUrl);
    if (ok) {
      setCopiedInvite(true);
      onToast('Invite link copied to clipboard.');
      setTimeout(() => setCopiedInvite(false), 2000);
    } else {
      onToast(`Room URL: ${inviteUrl}`);
    }
  };

  const handleProblemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!problemInput.trim() || isFetchingProblem) return;
    setDropdownOpen(false);
    onFetchProblem(problemInput.trim());
  };

  const handleSelectSuggestion = (item: SearchResultItem) => {
    setProblemInput(item.problemId);
    setDropdownOpen(false);
    onFetchProblem(item.problemId);
  };

  const isFullyConnected = socketConnected && yjsStatus === 'connected';

  return (
    <header className="h-13 px-3.5 py-2 border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-[#0c1016] flex items-center justify-between gap-3 shrink-0 transition-colors duration-200">
      {/* Left: Back + Geometric Mark + Room Metadata + Invite */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={handleBack}
          title="Leave room and go back home"
          className="h-8 px-2.5 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 hover:bg-slate-50 dark:hover:bg-zinc-900 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={handleBack}
          className="hidden sm:flex items-center hover:opacity-80 transition-opacity"
          title="Back to CFCollab home"
        >
          <BrandMark compact />
        </button>

        <div className="h-5 w-px bg-slate-200 dark:bg-zinc-800" />

        <div className="flex items-center gap-2">
          <span
            title={`Socket: ${socketConnected ? 'connected' : 'disconnected'} | Editor sync: ${yjsStatus}`}
            className={`h-2 w-2 shrink-0 ${
              isFullyConnected ? 'bg-[#4a7eb6]' : 'bg-amber-400 animate-pulse'
            }`}
          />
          <div className="hidden lg:flex items-center gap-1.5 max-w-[180px]">
            {visibility === 'private' ? (
              <Lock className="h-3 w-3 text-[#4a7eb6] shrink-0" />
            ) : (
              <Globe className="h-3 w-3 text-slate-400 shrink-0" />
            )}
            <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
              {roomName}
            </span>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-zinc-400">
            #{roomId}
          </span>
          <button
            type="button"
            onClick={handleCopyInvite}
            title="Copy Invite Link"
            className="h-7 px-2.5 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 bg-slate-50 dark:bg-zinc-900 text-[11px] font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            {copiedInvite ? (
              <Check className="h-3 w-3 text-[#4a7eb6]" />
            ) : (
              <Link2 className="h-3 w-3 opacity-75" />
            )}
            <span>{copiedInvite ? 'Copied' : 'Copy Invite'}</span>
          </button>
        </div>
      </div>

      {/* Center: Problem Loader + Live CF Search */}
      <form
        ref={searchBoxRef}
        onSubmit={handleProblemSubmit}
        className="relative flex-1 max-w-md flex items-center"
      >
        <div className="relative flex-1">
          <Search className="h-3.5 w-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={problemInput}
            onFocus={() => setDropdownOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setDropdownOpen(false);
            }}
            onChange={(e) => {
              setProblemInput(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder="Search CF problem (1900A, Water...) or paste URL"
            className="w-full h-8 pl-8 pr-3 bg-slate-50 dark:bg-[#10151d] border border-slate-200 dark:border-zinc-800 text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#4a7eb6] transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={isFetchingProblem || !problemInput.trim()}
          className="h-8 px-3 border border-l-0 border-slate-200 dark:border-zinc-800 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-zinc-200 whitespace-nowrap shrink-0 transition-colors"
        >
          {isFetchingProblem ? 'Loading...' : 'Load'}
        </button>

        {dropdownOpen && searchResults.length > 0 && (
          <div className="absolute left-0 right-0 top-9 z-40 bg-white dark:bg-[#10151d] border border-slate-200 dark:border-zinc-700 shadow-xl max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800/70">
            {searchResults.map((item) => (
              <button
                key={item.problemId}
                type="button"
                onClick={() => handleSelectSuggestion(item)}
                className="w-full px-3 py-2 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/70 flex items-center justify-between gap-2 transition-colors"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="text-[11px] font-mono font-semibold text-[#2c5d94] dark:text-[#78ace3] shrink-0">
                    {item.problemId}
                  </span>
                  <span className="text-xs text-slate-800 dark:text-zinc-200 truncate">
                    {item.title}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {typeof item.rating === 'number' && (
                    <span className="text-[10px] font-mono px-1.5 py-0.5 bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                      {item.rating}
                    </span>
                  )}
                  {item.cached && (
                    <span
                      title="Cached on server — loads instantly without Cloudflare"
                      className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-700/40 text-emerald-700 dark:text-emerald-300 flex items-center gap-0.5"
                    >
                      <Zap className="h-2.5 w-2.5" />
                      Instant
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Right: Room/Host Drawer + Theme + Members */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenAdminDrawer}
          className="relative h-8 px-2.5 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
        >
          <Shield className="h-3.5 w-3.5 text-[#4a7eb6]" />
          <span className="hidden sm:inline">{isAdmin ? 'Host' : 'Members'}</span>
          {isAdmin && pendingCount > 0 && (
            <span className="px-1.5 py-0.2 bg-[#4a7eb6] text-white text-[10px] font-mono font-bold">
              {pendingCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="h-8 w-8 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 dark:hover:border-zinc-600 text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0 transition-colors"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <Moon className="h-3.5 w-3.5 text-slate-700" />
          )}
        </button>

        {/* Active Participants */}
        <div className="hidden md:flex items-center gap-1" title="Active participants in room">
          {participants.slice(0, 4).map((p) => {
            const initials = p.name.slice(0, 2).toUpperCase();
            return (
              <div
                key={p.userId}
                title={`${p.name}${p.isAdmin ? ' (Host)' : ''}${
                  p.userId === selfUserId ? ' (you)' : ''
                }`}
                className="h-7 px-1.5 flex items-center gap-1 text-[11px] font-medium border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 transition-all"
              >
                <span
                  className="h-4 w-4 flex items-center justify-center text-[9px] font-bold text-zinc-950 shrink-0"
                  style={{ backgroundColor: p.color }}
                >
                  {initials}
                </span>
              </div>
            );
          })}
          {participants.length > 4 && (
            <span className="h-7 px-2 border border-slate-200 dark:border-zinc-800 text-[11px] font-mono text-slate-600 dark:text-zinc-300 flex items-center">
              +{participants.length - 4}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
