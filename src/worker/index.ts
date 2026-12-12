import { Hono } from 'hono';

type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
};

interface Member {
  id: string;
  name: string;
  color: string;
}

interface SyncExpensePayload {
  id: string;
  roomId: string;
  title: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitAmong: string[];
  updatedAt: number;
  deleted?: boolean;
}

const app = new Hono<{ Bindings: Bindings }>();

app.get('/api/health', (c) => {
  return c.json({ status: 'ok', runtime: 'Cloudflare Workers / rucloud' });
});

// 取得房間資訊與成員（供輸入房間 ID 加入時查詢）
app.get('/api/rooms/:roomId', async (c) => {
  const roomId = c.req.param('roomId').toUpperCase();
  const room = await c.env.DB.prepare(
    'SELECT room_id, room_name, members, updated_at FROM rooms WHERE room_id = ?1'
  )
    .bind(roomId)
    .first<any>();

  if (!room) {
    return c.json({ exists: false }, 404);
  }

  return c.json({
    exists: true,
    roomId: room.room_id,
    roomName: room.room_name,
    members: JSON.parse(room.members) as Member[],
    updatedAt: room.updated_at,
  });
});

// 房間狀態與帳目雙向同步
app.post('/api/rooms/:roomId/sync', async (c) => {
  const roomId = c.req.param('roomId').toUpperCase();
  const body = await c.req.json<{
    roomName?: string;
    members?: Member[];
    roomUpdatedAt?: number;
    lastSyncAt: number;
    changes: SyncExpensePayload[];
  }>();

  // 1. 同步房間名稱與成員列表（支援隨時修改分擔人姓名）
  if (body.roomName && body.members) {
    await c.env.DB.prepare(`
      INSERT INTO rooms (room_id, room_name, members, updated_at)
      VALUES (?1, ?2, ?3, ?4)
      ON CONFLICT(room_id) DO UPDATE SET
        room_name = excluded.room_name,
        members = excluded.members,
        updated_at = excluded.updated_at
      WHERE excluded.updated_at >= rooms.updated_at
    `)
      .bind(
        roomId,
        body.roomName,
        JSON.stringify(body.members),
        body.roomUpdatedAt || Date.now()
      )
      .run();
  }

  // 2. 寫入消費明細異動
  const statements: D1PreparedStatement[] = [];
  for (const item of body.changes || []) {
    statements.push(
      c.env.DB.prepare(`
        INSERT INTO expenses (id, room_id, title, amount, currency, paid_by, split_among, updated_at, deleted)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(id) DO UPDATE SET
          title = excluded.title,
          amount = excluded.amount,
          currency = excluded.currency,
          paid_by = excluded.paid_by,
          split_among = excluded.split_among,
          updated_at = excluded.updated_at,
          deleted = excluded.deleted
        WHERE excluded.updated_at > expenses.updated_at
      `).bind(
        item.id,
        roomId,
        item.title,
        Math.round(item.amount),
        item.currency || 'TWD',
        item.paidBy,
        JSON.stringify(item.splitAmong),
        item.updatedAt,
        item.deleted ? 1 : 0
      )
    );
  }

  if (statements.length > 0) {
    await c.env.DB.batch(statements);
  }

  // 3. 回傳最新房間狀態與增量帳目
  const roomRow = await c.env.DB.prepare(
    'SELECT room_name, members, updated_at FROM rooms WHERE room_id = ?1'
  )
    .bind(roomId)
    .first<any>();

  const { results } = await c.env.DB.prepare(`
    SELECT id, room_id, title, amount, currency, paid_by, split_among, updated_at, deleted
    FROM expenses
    WHERE room_id = ?1 AND updated_at > ?2
    ORDER BY updated_at ASC
  `)
    .bind(roomId, body.lastSyncAt || 0)
    .all();

  const serverChanges: SyncExpensePayload[] = (results || []).map((row: any) => ({
    id: row.id,
    roomId: row.room_id,
    title: row.title,
    amount: row.amount,
    currency: row.currency,
    paidBy: row.paid_by,
    splitAmong: JSON.parse(row.split_among),
    updatedAt: row.updated_at,
    deleted: row.deleted === 1,
  }));

  return c.json({
    serverTime: Date.now(),
    room: roomRow
      ? {
          roomName: roomRow.room_name,
          members: JSON.parse(roomRow.members),
          updatedAt: roomRow.updated_at,
        }
      : null,
    changes: serverChanges,
  });
});

app.get('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
