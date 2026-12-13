import { RoomState, TestCase } from '../types';

export interface RoomStore {
  getRoom(roomId: string): Promise<RoomState | undefined>;
  createRoom(roomId: string): Promise<RoomState>;
  getOrCreateRoom(roomId: string): Promise<RoomState>;
  saveRoom(room: RoomState): Promise<void>;
  deleteRoom(roomId: string): Promise<void>;
  listRoomIds(): Promise<string[]>;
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

  async createRoom(roomId: string): Promise<RoomState> {
    const existing = this.rooms.get(roomId);
    if (existing) {
      return existing;
    }

    const now = Date.now();
    const room: RoomState = {
      roomId,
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

    this.rooms.set(roomId, room);
    return room;
  }

  async getOrCreateRoom(roomId: string): Promise<RoomState> {
    return this.createRoom(roomId);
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
