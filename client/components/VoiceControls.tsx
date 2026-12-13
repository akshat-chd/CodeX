'use client';

import { useEffect, useRef, useState } from 'react';
import Peer, { MediaConnection } from 'peerjs';
import type { Socket } from 'socket.io-client';
import { Mic, MicOff, Phone, PhoneOff, Volume2 } from 'lucide-react';
import { RoomParticipant } from '@/types/room';

interface VoiceControlsProps {
  roomId: string;
  socket: Socket | null;
  participants: RoomParticipant[];
  selfUserId: string;
  onSpeakingUsersChange: (speakingUserIds: Set<string>) => void;
  onToast: (message: string) => void;
}

interface RemoteAudioEntry {
  peerId: string;
  stream: MediaStream;
  audioEl: HTMLAudioElement;
}

interface AnalyserEntry {
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
}

export default function VoiceControls({
  roomId,
  socket,
  participants,
  selfUserId,
  onSpeakingUsersChange,
  onToast,
}: VoiceControlsProps) {
  const [inVoice, setInVoice] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [muted, setMuted] = useState(false);

  const peerRef = useRef<Peer | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const callsRef = useRef<Map<string, MediaConnection>>(new Map());
  const remoteAudiosRef = useRef<Map<string, RemoteAudioEntry>>(new Map());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<Map<string, AnalyserEntry>>(new Map());
  const participantsRef = useRef<RoomParticipant[]>(participants);
  participantsRef.current = participants;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const inVoiceRef = useRef(inVoice);
  inVoiceRef.current = inVoice;

  const ensureAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (!audioContextRef.current || audioContextRef.current.state === 'closed') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioContextRef.current = new AudioCtx();
      }
    }
    if (audioContextRef.current?.state === 'suspended') {
      audioContextRef.current.resume().catch(() => {});
    }
    return audioContextRef.current;
  };

  const attachAnalyser = (key: string, stream: MediaStream) => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analysersRef.current.set(key, {
        analyser,
        data: new Uint8Array(analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>,
      });
    } catch {
      // Ignore if stream has no audio track
    }
  };

  const detachRemotePeer = (peerId: string) => {
    const call = callsRef.current.get(peerId);
    if (call) {
      try {
        call.close();
      } catch {
        // ignore
      }
      callsRef.current.delete(peerId);
    }
    const entry = remoteAudiosRef.current.get(peerId);
    if (entry) {
      entry.audioEl.pause();
      entry.audioEl.srcObject = null;
      entry.audioEl.remove();
      remoteAudiosRef.current.delete(peerId);
    }
    analysersRef.current.delete(`peer:${peerId}`);
  };

  const attachRemoteStream = (peerId: string, stream: MediaStream) => {
    if (remoteAudiosRef.current.has(peerId)) {
      const existing = remoteAudiosRef.current.get(peerId)!;
      existing.stream = stream;
      existing.audioEl.srcObject = stream;
      return;
    }

    const audioEl = document.createElement('audio');
    audioEl.autoplay = true;
    audioEl.setAttribute('playsinline', 'true');
    audioEl.srcObject = stream;
    audioContainerRef.current?.appendChild(audioEl);

    remoteAudiosRef.current.set(peerId, { peerId, stream, audioEl });
    attachAnalyser(`peer:${peerId}`, stream);
  };

  const registerCallHandlers = (call: MediaConnection) => {
    const remotePeerId = call.peer;
    callsRef.current.set(remotePeerId, call);

    call.on('stream', (remoteStream) => {
      attachRemoteStream(remotePeerId, remoteStream);
    });
    call.on('close', () => {
      detachRemotePeer(remotePeerId);
    });
    call.on('error', () => {
      detachRemotePeer(remotePeerId);
    });
  };

  const cleanupVoice = (notifyServer: boolean) => {
    if (notifyServer && socket && inVoiceRef.current) {
      socket.emit('voice:leave', { roomId });
    }

    Array.from(callsRef.current.keys()).forEach((peerId) => detachRemotePeer(peerId));
    callsRef.current.clear();

    analysersRef.current.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (peerRef.current) {
      try {
        peerRef.current.destroy();
      } catch {
        // ignore
      }
      peerRef.current = null;
    }

    if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }

    onSpeakingUsersChange(new Set());
    setInVoice(false);
    setMuted(false);
    setIsJoining(false);
  };

  // Monitor audio levels using Web Audio API AnalyserNode for green speaking rings
  useEffect(() => {
    if (!inVoice) return;

    const interval = setInterval(() => {
      const nextSpeaking = new Set<string>();

      analysersRef.current.forEach((entry, key) => {
        entry.analyser.getByteFrequencyData(entry.data);
        let sum = 0;
        for (let i = 0; i < entry.data.length; i++) {
          sum += entry.data[i];
        }
        const avg = sum / entry.data.length;
        if (avg > 14) {
          if (key === 'self') {
            if (!mutedRef.current) {
              nextSpeaking.add(selfUserId);
            }
          } else if (key.startsWith('peer:')) {
            const peerId = key.slice(5);
            const matched = participantsRef.current.find((p) => p.peerId === peerId);
            if (matched && !matched.muted) {
              nextSpeaking.add(matched.userId);
            }
          }
        }
      });

      onSpeakingUsersChange(nextSpeaking);
    }, 110);

    return () => clearInterval(interval);
  }, [inVoice, selfUserId, onSpeakingUsersChange]);

  // Socket listeners for existing voice peers & peer departures
  useEffect(() => {
    if (!socket) return;

    const handleExistingPeers = (peers: RoomParticipant[]) => {
      const peer = peerRef.current;
      const stream = localStreamRef.current;
      if (!peer || !stream) return;

      for (const remote of peers) {
        if (!remote.peerId || callsRef.current.has(remote.peerId)) continue;
        const call = peer.call(remote.peerId, stream);
        if (call) {
          registerCallHandlers(call);
        }
      }
    };

    const handleUserLeft = ({ peerId }: { peerId?: string }) => {
      if (peerId) {
        detachRemotePeer(peerId);
      }
    };

    socket.on('voice:existing-peers', handleExistingPeers);
    socket.on('voice:user-left', handleUserLeft);

    return () => {
      socket.off('voice:existing-peers', handleExistingPeers);
      socket.off('voice:user-left', handleUserLeft);
    };
  }, [socket]);

  // Clean up on tab close or unmount
  useEffect(() => {
    const handleBeforeUnload = () => {
      cleanupVoice(true);
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      cleanupVoice(true);
    };
  }, [roomId, socket]);

  const handleJoinVoice = async () => {
    if (!socket || isJoining || inVoice) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      onToast(
        'Voice chat requires HTTPS (or localhost). Open CFCollab over HTTPS to enable microphone access.'
      );
      return;
    }

    setIsJoining(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStreamRef.current = stream;
      attachAnalyser('self', stream);

      const peer = new Peer({
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
          ],
        },
      });
      peerRef.current = peer;

      peer.on('open', (myPeerId) => {
        setInVoice(true);
        setIsJoining(false);
        setMuted(false);
        socket.emit('voice:join', { roomId, peerId: myPeerId });
        onToast('Joined voice channel');
      });

      peer.on('call', (incomingCall) => {
        if (!localStreamRef.current) return;
        incomingCall.answer(localStreamRef.current);
        registerCallHandlers(incomingCall);
      });

      peer.on('error', (err) => {
        onToast(`Voice connection warning: ${err.message}`);
      });
    } catch (err) {
      setIsJoining(false);
      const msg =
        err instanceof Error ? err.message : 'Microphone access was denied or unavailable.';
      onToast(`Unable to join voice: ${msg}`);
      cleanupVoice(false);
    }
  };

  const handleLeaveVoice = () => {
    cleanupVoice(true);
    onToast('Left voice channel');
  };

  const handleToggleMute = () => {
    if (!localStreamRef.current || !socket) return;
    const nextMuted = !muted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMuted(nextMuted);
    socket.emit('voice:mute-toggle', { roomId, muted: nextMuted });
  };

  const voiceParticipants = participants.filter((p) => p.inVoice);

  return (
    <div className="flex items-center gap-2">
      {/* Hidden audio elements container */}
      <div ref={audioContainerRef} className="hidden" aria-hidden="true" />

      {/* Voice Participants Pills */}
      {voiceParticipants.length > 0 && (
        <div className="hidden xl:flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
          <Volume2 className="h-3 w-3 text-emerald-500 shrink-0" />
          <div className="flex items-center gap-1">
            {voiceParticipants.map((vp) => (
              <span
                key={vp.userId}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-[11px] text-slate-700 dark:text-zinc-300"
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: vp.color }}
                />
                <span className="max-w-[70px] truncate">{vp.name}</span>
                {vp.muted && <MicOff className="h-2.5 w-2.5 text-rose-500" />}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Voice Action Buttons */}
      {!inVoice ? (
        <button
          type="button"
          onClick={handleJoinVoice}
          disabled={isJoining}
          className="h-8 px-2.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
        >
          <Phone className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{isJoining ? 'Joining...' : 'Join Voice'}</span>
        </button>
      ) : (
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleToggleMute}
            title={muted ? 'Unmute microphone' : 'Mute microphone'}
            className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              muted
                ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/25'
                : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200 dark:bg-zinc-800 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-700'
            }`}
          >
            {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-emerald-500" />}
            <span className="hidden md:inline">{muted ? 'Muted' : 'Mute'}</span>
          </button>

          <button
            type="button"
            onClick={handleLeaveVoice}
            title="Leave voice channel"
            className="h-8 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Leave</span>
          </button>
        </div>
      )}
    </div>
  );
}
