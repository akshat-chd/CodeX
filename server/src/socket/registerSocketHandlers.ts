import { Server, Socket } from 'socket.io';
import { docs as yjsDocs } from 'y-websocket/bin/utils';
import { RoomStore } from '../store/RoomStore';
import { Language, RoomParticipant, RoomState, RoomVisibility, TestCase } from '../types';

interface JoinPayload {
  roomId: string;
  userId: string;
  name: string;
  color: string;
}

interface WhiteboardElementLike {
  id?: string;
  version?: number;
  versionNonce?: number;
  isDeleted?: boolean;
  [key: string]: unknown;
}

function mergeWhiteboardElements(
  existing: Record<string, unknown>[],
  incoming: WhiteboardElementLike[]
): Record<string, unknown>[] {
  const map = new Map<string, WhiteboardElementLike>();
  for (const el of existing as WhiteboardElementLike[]) {
    if (el.id) map.set(el.id, el);
  }
  for (const el of incoming) {
    if (!el.id) continue;
    const prev = map.get(el.id);
    if (!prev) {
      map.set(el.id, el);
      continue;
    }
    const prevVer = prev.version ?? 0;
    const nextVer = el.version ?? 0;
    if (
      nextVer > prevVer ||
      (nextVer === prevVer && (el.versionNonce ?? 0) !== (prev.versionNonce ?? 0))
    ) {
      map.set(el.id, el);
    }
  }
  return Array.from(map.values());
}

function compactWhiteboard(elements: Record<string, unknown>[]): Record<string, unknown>[] {
  if (elements.length <= 250) return elements;
  return elements.filter((el) => !el.isDeleted);
}

export function isUserAuthorizedInRoom(room: RoomState, userId: string): boolean {
  if (!userId) return false;
  if (room.kickedUserIds.includes(userId)) return false;
  if (room.adminUserId === userId) return true;
  if (room.visibility === 'public') return true;
  return room.approvedUserIds.includes(userId);
}

function emitPendingToAdmin(io: Server, room: RoomState) {
  const adminParticipant = room.participants.find((p) => p.userId === room.adminUserId);
  if (adminParticipant) {
    io.to(adminParticipant.socketId).emit('admin:pending-requests', room.pendingRequests);
  }
}

function emitSettingsUpdate(io: Server, room: RoomState) {
  io.to(room.roomId).emit('room:settings-updated', {
    name: room.name,
    description: room.description,
    visibility: room.visibility,
    adminUserId: room.adminUserId,
    adminName: room.adminName,
    editorLocked: room.editorLocked,
    maxParticipants: room.maxParticipants,
  });
}

export function registerSocketHandlers(io: Server, store: RoomStore) {
  const socketToRoom = new Map<string, string>();
  const socketToWaitingRoom = new Map<string, { roomId: string; userId: string }>();

  io.on('connection', (socket: Socket) => {
    socket.on('room:join', async (payload: JoinPayload) => {
      const { roomId, userId, name, color } = payload || {};
      if (!roomId || !userId) return;

      const room = await store.getRoom(roomId);
      if (!room) {
        socket.emit('room:not-found', { roomId });
        return;
      }

      if (room.kickedUserIds.includes(userId)) {
        socket.emit('room:kicked', {
          roomId,
          reason: 'You were removed from this room by the host.',
        });
        return;
      }

      if (!isUserAuthorizedInRoom(room, userId)) {
        const cleanName = name?.trim() || 'Guest';
        const existingIdx = room.pendingRequests.findIndex((r) => r.userId === userId);
        const reqEntry = {
          userId,
          socketId: socket.id,
          name: cleanName,
          color: color || '#4f81bd',
          requestedAt: Date.now(),
        };
        if (existingIdx >= 0) {
          room.pendingRequests[existingIdx] = reqEntry;
        } else {
          room.pendingRequests.push(reqEntry);
        }
        await store.saveRoom(room);

        socketToWaitingRoom.set(socket.id, { roomId, userId });
        socket.emit('room:approval-required', {
          roomId: room.roomId,
          name: room.name,
          description: room.description,
          adminName: room.adminName,
        });
        emitPendingToAdmin(io, room);
        return;
      }

      const alreadyInRoom = room.participants.some((p) => p.userId === userId);
      if (!alreadyInRoom && room.participants.length >= room.maxParticipants) {
        socket.emit('room:full', {
          roomId,
          maxParticipants: room.maxParticipants,
        });
        return;
      }

      const prevRoomId = socketToRoom.get(socket.id);
      if (prevRoomId && prevRoomId !== roomId) {
        await removeParticipantFromRoom(io, store, socket, prevRoomId);
      }

      socketToWaitingRoom.delete(socket.id);
      socket.data.userId = userId;
      socket.join(roomId);
      socketToRoom.set(socket.id, roomId);

      const isAdmin = room.adminUserId === userId;
      if (isAdmin && name?.trim()) {
        room.adminName = name.trim();
      }

      const existingIdx = room.participants.findIndex(
        (p) => p.socketId === socket.id || p.userId === userId
      );

      const participant: RoomParticipant = {
        socketId: socket.id,
        userId,
        name: name?.trim() || 'Anonymous',
        color: color || '#4f81bd',
        inVoice: false,
        muted: false,
        isAdmin,
      };

      if (existingIdx >= 0) {
        room.participants[existingIdx] = participant;
      } else {
        room.participants.push(participant);
      }

      await store.saveRoom(room);

      socket.emit('room:state', {
        roomId: room.roomId,
        name: room.name,
        description: room.description,
        visibility: room.visibility,
        adminUserId: room.adminUserId,
        adminName: room.adminName,
        editorLocked: room.editorLocked,
        maxParticipants: room.maxParticipants,
        pendingRequests: isAdmin ? room.pendingRequests : [],
        problem: room.problem,
        language: room.language,
        testCases: room.testCases,
        executionResults: room.executionResults,
        compilerError: room.compilerError,
        isExecuting: room.isExecuting,
        whiteboardElements: room.whiteboardElements,
        participants: room.participants,
      });

      io.to(roomId).emit('room:participants', room.participants);
    });

    // Admin actions
    socket.on(
      'admin:approve-join',
      async ({ roomId, targetUserId }: { roomId: string; targetUserId: string }) => {
        const room = await store.getRoom(roomId);
        if (!room || room.adminUserId !== socket.data.userId) return;

        const req = room.pendingRequests.find((r) => r.userId === targetUserId);
        room.pendingRequests = room.pendingRequests.filter((r) => r.userId !== targetUserId);
        if (!room.approvedUserIds.includes(targetUserId)) {
          room.approvedUserIds.push(targetUserId);
        }
        room.kickedUserIds = room.kickedUserIds.filter((id) => id !== targetUserId);
        await store.saveRoom(room);

        emitPendingToAdmin(io, room);
        if (req?.socketId) {
          io.to(req.socketId).emit('room:join-approved', { roomId });
        }
      }
    );

    socket.on(
      'admin:decline-join',
      async ({ roomId, targetUserId }: { roomId: string; targetUserId: string }) => {
        const room = await store.getRoom(roomId);
        if (!room || room.adminUserId !== socket.data.userId) return;

        const req = room.pendingRequests.find((r) => r.userId === targetUserId);
        room.pendingRequests = room.pendingRequests.filter((r) => r.userId !== targetUserId);
        await store.saveRoom(room);

        emitPendingToAdmin(io, room);
        if (req?.socketId) {
          io.to(req.socketId).emit('room:join-declined', { roomId });
        }
      }
    );

    socket.on(
      'admin:kick',
      async ({ roomId, targetUserId }: { roomId: string; targetUserId: string }) => {
        const room = await store.getRoom(roomId);
        if (!room || room.adminUserId !== socket.data.userId) return;
        if (!targetUserId || targetUserId === room.adminUserId) return;

        const target = room.participants.find((p) => p.userId === targetUserId);
        room.participants = room.participants.filter((p) => p.userId !== targetUserId);
        room.approvedUserIds = room.approvedUserIds.filter((id) => id !== targetUserId);
        if (!room.kickedUserIds.includes(targetUserId)) {
          room.kickedUserIds.push(targetUserId);
        }
        await store.saveRoom(room);

        if (target?.socketId) {
          const targetSock = io.sockets.sockets.get(target.socketId);
          targetSock?.leave(roomId);
          socketToRoom.delete(target.socketId);
          io.to(target.socketId).emit('room:kicked', {
            roomId,
            reason: 'You were removed from the room by the host.',
          });
          if (target.inVoice && target.peerId) {
            io.to(roomId).emit('voice:user-left', {
              socketId: target.socketId,
              peerId: target.peerId,
            });
          }
        }

        io.to(roomId).emit('room:participants', room.participants);
      }
    );

    socket.on(
      'admin:transfer',
      async ({ roomId, targetUserId }: { roomId: string; targetUserId: string }) => {
        const room = await store.getRoom(roomId);
        if (!room || room.adminUserId !== socket.data.userId) return;

        const target = room.participants.find((p) => p.userId === targetUserId);
        if (!target) return;

        room.adminUserId = target.userId;
        room.adminName = target.name;
        room.participants = room.participants.map((p) => ({
          ...p,
          isAdmin: p.userId === target.userId,
        }));
        await store.saveRoom(room);

        io.to(roomId).emit('room:participants', room.participants);
        emitSettingsUpdate(io, room);
        emitPendingToAdmin(io, room);
      }
    );

    socket.on(
      'admin:update-settings',
      async ({
        roomId,
        visibility,
        editorLocked,
        name,
        description,
        maxParticipants,
      }: {
        roomId: string;
        visibility?: RoomVisibility;
        editorLocked?: boolean;
        name?: string;
        description?: string;
        maxParticipants?: number;
      }) => {
        const room = await store.getRoom(roomId);
        if (!room || room.adminUserId !== socket.data.userId) return;

        if (visibility === 'public' || visibility === 'private') {
          room.visibility = visibility;
          if (visibility === 'public' && room.pendingRequests.length > 0) {
            // Auto-admit waiting lobby if room switched to public
            for (const req of room.pendingRequests) {
              if (!room.approvedUserIds.includes(req.userId)) {
                room.approvedUserIds.push(req.userId);
              }
              io.to(req.socketId).emit('room:join-approved', { roomId });
            }
            room.pendingRequests = [];
            emitPendingToAdmin(io, room);
          }
        }
        if (typeof editorLocked === 'boolean') {
          room.editorLocked = editorLocked;
        }
        if (typeof name === 'string' && name.trim()) {
          room.name = name.trim().slice(0, 60);
        }
        if (typeof description === 'string') {
          room.description = description.trim().slice(0, 160);
        }
        if (typeof maxParticipants === 'number') {
          room.maxParticipants = Math.min(Math.max(maxParticipants, 2), 20);
        }

        await store.saveRoom(room);
        emitSettingsUpdate(io, room);
      }
    );

    socket.on('admin:clear-whiteboard', async ({ roomId }: { roomId: string }) => {
      const room = await store.getRoom(roomId);
      if (!room || room.adminUserId !== socket.data.userId) return;
      room.whiteboardElements = [];
      await store.saveRoom(room);
      io.to(roomId).emit('whiteboard:cleared');
    });

    socket.on('admin:close-room', async ({ roomId }: { roomId: string }) => {
      const room = await store.getRoom(roomId);
      if (!room || room.adminUserId !== socket.data.userId) return;

      io.to(roomId).emit('room:closed', {
        roomId,
        reason: 'This room was closed by the host.',
      });

      for (const req of room.pendingRequests) {
        io.to(req.socketId).emit('room:join-declined', { roomId });
      }

      await store.deleteRoom(roomId);
      const ydoc = yjsDocs.get(roomId);
      if (ydoc) {
        ydoc.destroy();
        yjsDocs.delete(roomId);
      }
    });

    // Collaborative state handlers
    socket.on(
      'code:language-change',
      async ({ roomId, language }: { roomId: string; language: Language }) => {
        if (!roomId || !language) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        if (room.editorLocked && room.adminUserId !== socket.data.userId) return;
        room.language = language;
        await store.saveRoom(room);
        socket.to(roomId).emit('code:language-change', { language });
      }
    );

    socket.on(
      'tests:add',
      async ({ roomId, testCase }: { roomId: string; testCase: TestCase }) => {
        if (!roomId || !testCase) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        room.testCases.push(testCase);
        await store.saveRoom(room);
        io.to(roomId).emit('tests:updated', room.testCases);
      }
    );

    socket.on(
      'tests:update',
      async ({ roomId, testCase }: { roomId: string; testCase: TestCase }) => {
        if (!roomId || !testCase) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        const idx = room.testCases.findIndex((t) => t.id === testCase.id);
        if (idx >= 0) {
          room.testCases[idx] = testCase;
          await store.saveRoom(room);
          io.to(roomId).emit('tests:updated', room.testCases);
        }
      }
    );

    socket.on(
      'tests:delete',
      async ({ roomId, testId }: { roomId: string; testId: string }) => {
        if (!roomId || !testId) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        room.testCases = room.testCases.filter((t) => t.id !== testId);
        delete room.executionResults[testId];
        await store.saveRoom(room);
        io.to(roomId).emit('tests:updated', room.testCases);
        io.to(roomId).emit('tests:results', {
          results: room.executionResults,
          compilerError: room.compilerError,
          isExecuting: room.isExecuting,
        });
      }
    );

    socket.on(
      'whiteboard:sync',
      async ({
        roomId,
        elements,
      }: {
        roomId: string;
        elements: WhiteboardElementLike[];
      }) => {
        if (!roomId || !Array.isArray(elements)) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        room.whiteboardElements = compactWhiteboard(
          mergeWhiteboardElements(room.whiteboardElements, elements)
        );
        await store.saveRoom(room);
        socket.to(roomId).emit('whiteboard:update', {
          elements,
          senderSocketId: socket.id,
        });
      }
    );

    socket.on('voice:join', async ({ roomId, peerId }: { roomId: string; peerId: string }) => {
      if (!roomId || !peerId) return;
      const room = await store.getRoom(roomId);
      if (!room) return;
      const participant = room.participants.find((p) => p.socketId === socket.id);
      if (participant) {
        participant.inVoice = true;
        participant.peerId = peerId;
        participant.muted = false;
      }
      await store.saveRoom(room);

      const otherVoicePeers = room.participants.filter(
        (p) => p.inVoice && p.peerId && p.socketId !== socket.id
      );
      socket.emit('voice:existing-peers', otherVoicePeers);
      io.to(roomId).emit('room:participants', room.participants);
    });

    socket.on('voice:leave', async ({ roomId }: { roomId: string }) => {
      if (!roomId) return;
      const room = await store.getRoom(roomId);
      if (!room) return;
      const participant = room.participants.find((p) => p.socketId === socket.id);
      const oldPeerId = participant?.peerId;
      if (participant) {
        participant.inVoice = false;
        participant.peerId = undefined;
        participant.muted = false;
        await store.saveRoom(room);
      }
      io.to(roomId).emit('room:participants', room.participants);
      if (oldPeerId) {
        socket.to(roomId).emit('voice:user-left', { socketId: socket.id, peerId: oldPeerId });
      }
    });

    socket.on(
      'voice:mute-toggle',
      async ({ roomId, muted }: { roomId: string; muted: boolean }) => {
        if (!roomId) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
        const participant = room.participants.find((p) => p.socketId === socket.id);
        if (participant) {
          participant.muted = muted;
          await store.saveRoom(room);
          io.to(roomId).emit('room:participants', room.participants);
        }
      }
    );

    socket.on('disconnect', async () => {
      const waiting = socketToWaitingRoom.get(socket.id);
      socketToWaitingRoom.delete(socket.id);
      if (waiting) {
        const room = await store.getRoom(waiting.roomId);
        if (room) {
          room.pendingRequests = room.pendingRequests.filter(
            (r) => r.socketId !== socket.id
          );
          await store.saveRoom(room);
          emitPendingToAdmin(io, room);
        }
      }

      const roomId = socketToRoom.get(socket.id);
      socketToRoom.delete(socket.id);
      if (roomId) {
        await removeParticipantFromRoom(io, store, socket, roomId);
      }
    });
  });
}

async function removeParticipantFromRoom(
  io: Server,
  store: RoomStore,
  socket: Socket,
  roomId: string
) {
  socket.leave(roomId);
  const room = await store.getRoom(roomId);
  if (!room) return;

  const leaving = room.participants.find((p) => p.socketId === socket.id);
  room.participants = room.participants.filter((p) => p.socketId !== socket.id);
  await store.saveRoom(room);

  io.to(roomId).emit('room:participants', room.participants);
  if (leaving?.inVoice && leaving.peerId) {
    io.to(roomId).emit('voice:user-left', {
      socketId: socket.id,
      peerId: leaving.peerId,
    });
  }
}
