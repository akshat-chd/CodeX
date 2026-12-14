import { RoomPublicSummary, RoomState, RoomVisibility, TestCase } from '../types';

export interface CreateRoomOptions {
  roomId: string;
  name?: string;
  description?: string;
  visibility?: RoomVisibility;
  adminUserId?: string;
  adminName?: string;
  maxParticipants?: number;
}

export interface RoomStore {
  getRoom(roomId: string): Promise<RoomState | undefined>;
  createRoom(options: CreateRoomOptions): Promise<RoomState>;
  saveRoom(room: RoomState): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  listRoomIds(): Promise<string[]>;
  listPublicRooms(): Promise<RoomPublicSummary[]>;
  cleanupIdleRooms(idleTtlMs: number): Promise<string[]>;
}

const DEFAULT_SAMPLE_TEST: TestCase = {
  id: 'custom-1',
  name: 'Custom 1',
  input: '',
  expectedOutput: '',
  isSample: false,
};

export class InMemoryRoomStore implements RoomStore {
  private rooms = new Map<string, RoomState>();

  async getRoom(roomId: string): Promise<RoomState | undefined> {
    return this.rooms.get(roomId);
  }

  async createRoom(options: CreateRoomOptions): Promise<RoomState> {
    const existing = this.rooms.get(options.roomId);
    if (existing) {
      return existing;
    }

    const now = Date.now();
    const adminUserId = options.adminUserId?.trim() || 'host';
    const maxParticipants = Math.min(Math.max(Number(options.maxParticipants || 8), 2), 20);

    const room: RoomState = {
      roomId: options.roomId,
      name: options.name?.trim() || `Room ${options.roomId}`,
      description: options.description?.trim() || '',
      visibility: options.visibility === 'private' ? 'private' : 'public',
      adminUserId,
      adminName: options.adminName?.trim() || 'Host',
      approvedUserIds: [adminUserId],
      pendingRequests: [],
      kickedUserIds: [],
      editorLocked: false,
      maxParticipants,
      problem: null,
      language: 'cpp',
      testCases: [{ ...DEFAULT_SAMPLE_TEST }],
      executionResults: {},
      compilerError: null,
      isExecuting: false,
      whiteboardElements: [],
      participants: [],
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(options.roomId, room);
    return room;
  }

  async saveRoom(room: RoomState): Promise<void> {
    room.updatedAt = Date.now();
    this.rooms.set(room.roomId, room);
  }

  async deleteRoom(roomId: string): Promise<void> {
    this.rooms.delete(roomId);
  }

  async listRoomIds(): Promise<string[]> {
    return Array.from(this.rooms.keys());
  }

  async listPublicRooms(): Promise<RoomPublicSummary[]> {
    const result: RoomPublicSummary[] = [];
    for (const room of this.rooms.values()) {
      if (room.visibility !== 'public') continue;
      result.push({
        roomId: room.roomId,
        name: room.name,
        description: room.description,
        adminName: room.adminName,
        participantCount: room.participants.length,
        maxParticipants: room.maxParticipants,
        problemId: room.problem?.problemId,
        problemTitle: room.problem?.title,
        createdAt: room.createdAt,
      });
    }
    return result.sort((a, b) => b.createdAt - a.createdAt);
  }

  async cleanupIdleRooms(idleTtlMs: number): Promise<string[]> {
    const cutoff = Date.now() - idleTtlMs;
    const removed: string[] = [];
    for (const [id, room] of this.rooms.entries()) {
      if (room.participants.length === 0 && room.updatedAt < cutoff) {
        this.rooms.delete(id);
        removed.push(id);
      }
    }
    return removed;
  }
}
