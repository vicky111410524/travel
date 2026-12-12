import Dexie, { Table } from 'dexie';
import { ExpenseItem, Member } from '../core/settlement';

export interface LocalRoom {
  roomId: string;
  roomName: string;
  members: Member[];
  updatedAt: number;
}

export interface LocalExpense extends ExpenseItem {
  synced: number;
}

class TripSplitterProDB extends Dexie {
  rooms!: Table<LocalRoom, string>;
  expenses!: Table<LocalExpense, string>;

  constructor() {
    super('TripSplitterProDB');
    this.version(1).stores({
      rooms: 'roomId',
      expenses: 'id, roomId, updatedAt, synced',
    });
  }
}

export const db = new TripSplitterProDB();

const AVATAR_COLORS = [
  '#4f46e5', '#0284c7', '#059669', '#d97706',
  '#dc2626', '#7c3aed', '#db2777', '#0d9488'
];

export function pickColor(index: number): string {
  return AVATAR_COLORS[index % AVATAR_COLORS.length];
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export async function createOrJoinRoom(params: {
  mode: 'create' | 'join';
  userName: string;
  roomName?: string;
  roomId?: string;
}): Promise<{ room: LocalRoom; currentUserId: string }> {
  const cleanUserName = params.userName.trim();
  const roomId = (params.mode === 'create' ? generateRoomCode() : params.roomId || '')
    .trim()
    .toUpperCase();

  // 先嘗試從雲端 API 查詢房間是否已存在
  let existingRoom: LocalRoom | null = null;
  try {
    const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}`);
    if (res.ok) {
      const data = await res.json();
      if (data.exists) {
        existingRoom = {
          roomId: data.roomId,
          roomName: data.roomName,
          members: data.members,
          updatedAt: data.updatedAt,
        };
      }
    }
  } catch {
    // 若後端尚未啟動，降級查詢本機 IndexedDB
  }

  if (!existingRoom) {
    const local = await db.rooms.get(roomId);
    if (local) existingRoom = local;
  }

  if (params.mode === 'join' && !existingRoom) {
    throw new Error(`找不到房間代碼「${roomId}」，請確認代碼是否正確，或改用「建立新房間」。`);
  }

  let room: LocalRoom;
  let currentUserId: string;

  if (existingRoom) {
    // 檢查登入者名字是否已在房間成員內
    const matched = existingRoom.members.find(
      (m) => m.name.toLowerCase() === cleanUserName.toLowerCase()
    );
    if (matched) {
      currentUserId = matched.id;
      room = existingRoom;
    } else {
      const newMember: Member = {
        id: crypto.randomUUID(),
        name: cleanUserName,
        color: pickColor(existingRoom.members.length),
      };
      currentUserId = newMember.id;
      room = {
        ...existingRoom,
        members: [...existingRoom.members, newMember],
        updatedAt: Date.now(),
      };
    }
  } else {
    const creator: Member = {
      id: crypto.randomUUID(),
      name: cleanUserName,
      color: pickColor(0),
    };
    currentUserId = creator.id;
    room = {
      roomId,
      roomName: params.roomName?.trim() || `${cleanUserName} 的旅遊團`,
      members: [creator],
      updatedAt: Date.now(),
    };
  }

  await db.rooms.put(room);
  syncRoomWithServer(roomId).catch(() => {});
  return { room, currentUserId };
}

export async function updateRoomMembers(roomId: string, members: Member[]) {
  const room = await db.rooms.get(roomId);
  if (!room) return;
  await db.rooms.put({
    ...room,
    members,
    updatedAt: Date.now(),
  });
  syncRoomWithServer(roomId).catch(() => {});
}

export async function addExpenseLocal(
  data: Omit<ExpenseItem, 'id' | 'updatedAt'>
) {
  const newItem: LocalExpense = {
    ...data,
    id: crypto.randomUUID(),
    updatedAt: Date.now(),
    synced: 0,
  };
  await db.expenses.put(newItem);
  syncRoomWithServer(data.roomId).catch(() => {});
  return newItem;
}

export async function deleteExpenseLocal(id: string, roomId: string) {
  await db.expenses.update(id, {
    deleted: true,
    updatedAt: Date.now(),
    synced: 0,
  });
  syncRoomWithServer(roomId).catch(() => {});
}

export async function syncRoomWithServer(roomId: string): Promise<boolean> {
  const room = await db.rooms.get(roomId);
  const unsynced = await db.expenses.where({ roomId, synced: 0 }).toArray();

  const lastSyncKey = `lastSync_${roomId}`;
  const lastSyncAt = Number(localStorage.getItem(lastSyncKey) || 0);

  const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomName: room?.roomName,
      members: room?.members,
      roomUpdatedAt: room?.updatedAt,
      lastSyncAt,
      changes: unsynced,
    }),
  });

  if (!res.ok) throw new Error('Sync failed');
  const data = await res.json();

  await db.transaction('rw', db.rooms, db.expenses, async () => {
    if (data.room && (!room || data.room.updatedAt >= room.updatedAt)) {
      await db.rooms.put({
        roomId,
        roomName: data.room.roomName,
        members: data.room.members,
        updatedAt: data.room.updatedAt,
      });
    }
    for (const item of unsynced) {
      await db.expenses.update(item.id, { synced: 1 });
    }
    for (const remote of data.changes) {
      const localExisting = await db.expenses.get(remote.id);
      if (!localExisting || remote.updatedAt >= localExisting.updatedAt) {
        await db.expenses.put({ ...remote, synced: 1 });
      }
    }
  });

  localStorage.setItem(lastSyncKey, String(data.serverTime));
  return true;
}
