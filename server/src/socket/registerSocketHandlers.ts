import { Server, Socket } from 'socket.io';
import { RoomStore } from '../store/RoomStore';
import { Language, RoomParticipant, TestCase } from '../types';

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

export function registerSocketHandlers(io: Server, store: RoomStore) {
  const socketToRoom = new Map<string, string>();

  io.on('connection', (socket: Socket) => {
    socket.on('room:join', async (payload: JoinPayload) => {
      const { roomId, userId, name, color } = payload || {};
      if (!roomId || !userId) return;

      const room = await store.getRoom(roomId);
      if (!room) {
        socket.emit('room:not-found', { roomId });
        return;
      }

      const prevRoomId = socketToRoom.get(socket.id);
      if (prevRoomId && prevRoomId !== roomId) {
        await removeParticipantFromRoom(io, store, socket, prevRoomId);
      }

      socket.join(roomId);
      socketToRoom.set(socket.id, roomId);

      const existingIdx = room.participants.findIndex(
        (p) => p.socketId === socket.id || p.userId === userId
      );

      const participant: RoomParticipant = {
        socketId: socket.id,
        userId,
        name: name?.trim() || 'Anonymous',
        color: color || '#10b981',
        inVoice: false,
        muted: false,
      };

      if (existingIdx >= 0) {
        room.participants[existingIdx] = participant;
      } else {
        room.participants.push(participant);
      }

      await store.saveRoom(room);

      socket.emit('room:state', {
        roomId: room.roomId,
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

    socket.on(
      'code:language-change',
      async ({ roomId, language }: { roomId: string; language: Language }) => {
        if (!roomId || !language) return;
        const room = await store.getRoom(roomId);
        if (!room) return;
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
