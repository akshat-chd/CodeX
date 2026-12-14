'use client';

import { useState } from 'react';
import {
  Check,
  Crown,
  Eraser,
  Globe,
  Lock,
  Shield,
  Trash2,
  UserMinus,
  X,
} from 'lucide-react';
import { JoinRequest, RoomParticipant, RoomVisibility } from '@/types/room';

interface AdminDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomName: string;
  roomDescription: string;
  visibility: RoomVisibility;
  adminUserId: string;
  adminName: string;
  selfUserId: string;
  editorLocked: boolean;
  maxParticipants: number;
  participants: RoomParticipant[];
  pendingRequests: JoinRequest[];
  onApproveJoin: (targetUserId: string) => void;
  onDeclineJoin: (targetUserId: string) => void;
  onKickParticipant: (targetUserId: string) => void;
  onTransferAdmin: (targetUserId: string) => void;
  onUpdateSettings: (patch: {
    visibility?: RoomVisibility;
    editorLocked?: boolean;
  }) => void;
  onClearWhiteboard: () => void;
  onCloseRoom: () => void;
}

export default function AdminDrawer({
  isOpen,
  onClose,
  roomId,
  roomName,
  roomDescription,
  visibility,
  adminUserId,
  adminName,
  selfUserId,
  editorLocked,
  maxParticipants,
  participants,
  pendingRequests,
  onApproveJoin,
  onDeclineJoin,
  onKickParticipant,
  onTransferAdmin,
  onUpdateSettings,
  onClearWhiteboard,
  onCloseRoom,
}: AdminDrawerProps) {
  const [confirmClose, setConfirmClose] = useState(false);

  if (!isOpen) return null;

  const isAdmin = selfUserId === adminUserId;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]">
      <div className="w-full max-w-md h-full bg-white dark:bg-[#0f141c] border-l border-slate-200 dark:border-zinc-800 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#4a7eb6] dark:text-[#78ace3]">
              Room Controls · #{roomId}
            </div>
            <h3 className="font-serif text-lg text-slate-950 dark:text-zinc-50">
              {roomName}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 border border-slate-200 dark:border-zinc-800 hover:border-slate-400 text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Room Metadata */}
          <div className="p-3.5 border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-[#131922] space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-zinc-400">Visibility</span>
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-900 dark:text-zinc-100">
                {visibility === 'private' ? (
                  <>
                    <Lock className="h-3 w-3 text-[#4a7eb6]" /> Private (Approval Required)
                  </>
                ) : (
                  <>
                    <Globe className="h-3 w-3 text-emerald-600" /> Public
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-zinc-400">Host</span>
              <span className="font-medium text-slate-900 dark:text-zinc-100">{adminName}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-zinc-400">Capacity</span>
              <span className="font-mono text-slate-900 dark:text-zinc-100">
                {participants.length} / {maxParticipants}
              </span>
            </div>
            {roomDescription && (
              <p className="pt-2 border-t border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-300 leading-relaxed">
                {roomDescription}
              </p>
            )}
          </div>

          {/* Pending Join Requests (Admin Only) */}
          {isAdmin && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Join Requests ({pendingRequests.length})
                </h4>
              </div>

              {pendingRequests.length === 0 ? (
                <div className="p-3 border border-dashed border-slate-200 dark:border-zinc-800 text-xs text-slate-400 dark:text-zinc-500">
                  No pending requests right now.
                </div>
              ) : (
                <div className="border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800">
                  {pendingRequests.map((req) => (
                    <div
                      key={req.userId}
                      className="p-3 flex items-center justify-between gap-2 bg-amber-50/40 dark:bg-amber-950/10"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-5 w-5 flex items-center justify-center text-[10px] font-bold text-slate-950 shrink-0"
                          style={{ backgroundColor: req.color }}
                        >
                          {req.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                          {req.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onApproveJoin(req.userId)}
                          className="px-2.5 py-1 bg-slate-900 hover:bg-[#2c5d94] dark:bg-zinc-100 dark:hover:bg-[#699cd3] text-white dark:text-slate-950 text-[11px] font-medium flex items-center gap-1"
                        >
                          <Check className="h-3 w-3" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeclineJoin(req.userId)}
                          className="px-2 py-1 border border-slate-300 dark:border-zinc-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-[11px] text-rose-600 dark:text-rose-400"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Host Privileges (Admin Only) */}
          {isAdmin && (
            <section className="space-y-2.5">
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-[#4a7eb6]" />
                Host Privileges
              </h4>

              <div className="border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800 text-xs">
                <label className="p-3 flex items-center justify-between cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-900/50">
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">
                      Private Room (Require Approval)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Hides room from directory and requires your consent
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={visibility === 'private'}
                    onChange={(e) =>
                      onUpdateSettings({
                        visibility: e.target.checked ? 'private' : 'public',
                      })
                    }
                    className="h-4 w-4 accent-[#4a7eb6]"
                  />
                </label>

                <label className="p-3 flex items-center justify-between cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-900/50">
                  <div>
                    <div className="font-medium text-slate-800 dark:text-zinc-200">
                      Lock Editor for Guests
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Only you can type code or switch languages
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={editorLocked}
                    onChange={(e) =>
                      onUpdateSettings({ editorLocked: e.target.checked })
                    }
                    className="h-4 w-4 accent-[#4a7eb6]"
                  />
                </label>

                <div className="p-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={onClearWhiteboard}
                    className="flex-1 py-2 px-3 border border-slate-300 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-medium text-slate-700 dark:text-zinc-200 flex items-center justify-center gap-1.5"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    Clear Whiteboard
                  </button>

                  {!confirmClose ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClose(true)}
                      className="flex-1 py-2 px-3 border border-rose-300 dark:border-rose-500/40 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium text-rose-600 dark:text-rose-400 flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Close Room
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmClose(false);
                        onCloseRoom();
                      }}
                      className="flex-1 py-2 px-3 bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                    >
                      Confirm Close
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Participants List */}
          <section className="space-y-2.5">
            <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Members ({participants.length})
            </h4>

            <div className="border border-slate-200 dark:border-zinc-800 divide-y divide-slate-200 dark:divide-zinc-800">
              {participants.map((p) => {
                const isSelf = p.userId === selfUserId;
                return (
                  <div
                    key={p.userId}
                    className="p-3 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-6 w-6 flex items-center justify-center text-[10px] font-bold text-slate-950 shrink-0"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate flex items-center gap-1.5">
                          <span>{p.name}</span>
                          {isSelf && (
                            <span className="text-[10px] text-slate-400">(you)</span>
                          )}
                          {p.isAdmin && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-[#699cd3]/15 border border-[#699cd3]/40 text-[10px] font-mono text-[#2c5d94] dark:text-[#78ace3]">
                              <Crown className="h-2.5 w-2.5" />
                              Host
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isAdmin && !p.isAdmin && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTransferAdmin(p.userId)}
                          title="Transfer Host privileges"
                          className="px-2 py-1 border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] text-slate-600 dark:text-zinc-300"
                        >
                          Make Host
                        </button>
                        <button
                          type="button"
                          onClick={() => onKickParticipant(p.userId)}
                          title="Remove from room"
                          className="p-1.5 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-rose-600 dark:text-rose-400"
                        >
                          <UserMinus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
