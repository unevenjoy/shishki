import { rowToQueue, rowToRoom, roomUpdateValues } from '../../tgcloud/lib/room-record.js';

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function parseRoom(row) {
  return {
    ...row,
    rows: parseJson(row.rows, []),
    taken: parseJson(row.taken, [0, 0]),
    wins: parseJson(row.wins, [0, 0]),
    lastMove: parseJson(row.last_move, null),
    moveCount: row.move_count,
    rematch0: Boolean(row.rematch0),
    rematch1: Boolean(row.rematch1),
    p0Id: row.p0_id,
    p0Name: row.p0_name,
    p0Photo: row.p0_photo,
    p1Id: row.p1_id,
    p1Name: row.p1_name,
    p1Photo: row.p1_photo,
    closeReason: row.close_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * D1-репозиторий с тем же интерфейсом, что server/memory-repo.js
 * и tgcloud/lib/repo.js. Логика игры остаётся общей.
 */
export function createD1Repo(db) {
  return {
    async getRoom(code) {
      const row = await db
        .prepare('SELECT * FROM rooms WHERE code = ?')
        .bind(String(code || '').toUpperCase())
        .first();
      return row ? rowToRoom(parseRoom(row)) : null;
    },

    async findActiveRoomForUser(userId) {
      const id = String(userId);
      const row = await db
        .prepare(
          `SELECT * FROM rooms
           WHERE status != 'closed' AND (p0_id = ? OR p1_id = ?)
           ORDER BY updated_at DESC LIMIT 1`,
        )
        .bind(id, id)
        .first();
      return row ? rowToRoom(parseRoom(row)) : null;
    },

    async insertRoom(room) {
      try {
        await db
          .prepare(
            `INSERT INTO rooms (
              code, status, rows, turn, winner, taken, wins, last_move,
              move_count, round, revision, rematch0, rematch1,
              p0_id, p0_name, p0_photo, p1_id, p1_name, p1_photo,
              close_reason, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            room.code,
            room.status,
            JSON.stringify(room.rows),
            room.turn,
            room.winner,
            JSON.stringify(room.taken),
            JSON.stringify(room.wins || [0, 0]),
            room.lastMove ? JSON.stringify(room.lastMove) : null,
            room.moveCount,
            room.round,
            room.revision,
            room.rematch[0] ? 1 : 0,
            room.rematch[1] ? 1 : 0,
            String(room.p0.id),
            room.p0.name,
            room.p0.photo,
            room.p1 ? String(room.p1.id) : null,
            room.p1 ? room.p1.name : null,
            room.p1 ? room.p1.photo : null,
            room.closeReason,
            room.createdAt,
            room.updatedAt,
          )
          .run();
        return true;
      } catch (error) {
        if (/unique|constraint/i.test(String(error?.message || error))) return false;
        throw error;
      }
    },

    async updateRoom(room, expectedRevision) {
      const values = roomUpdateValues(room);
      const result = await db
        .prepare(
          `UPDATE rooms SET
            status = ?, rows = ?, turn = ?, winner = ?, taken = ?, wins = ?,
            last_move = ?, move_count = ?, round = ?, revision = ?,
            rematch0 = ?, rematch1 = ?, p0_name = ?, p0_photo = ?,
            p1_id = ?, p1_name = ?, p1_photo = ?, updated_at = ?
           WHERE code = ? AND revision = ? AND status != 'closed'`,
        )
        .bind(
          values.status,
          JSON.stringify(values.rows),
          values.turn,
          values.winner,
          JSON.stringify(values.taken),
          JSON.stringify(values.wins || [0, 0]),
          values.lastMove ? JSON.stringify(values.lastMove) : null,
          values.moveCount,
          values.round,
          values.revision,
          values.rematch0 ? 1 : 0,
          values.rematch1 ? 1 : 0,
          values.p0Name,
          values.p0Photo,
          values.p1Id == null ? null : String(values.p1Id),
          values.p1Name,
          values.p1Photo,
          values.updatedAt.getTime(),
          room.code,
          expectedRevision,
        )
        .run();
      return (result.meta?.changes ?? 0) > 0;
    },

    async closeRoom(code, reason) {
      const result = await db
        .prepare(
          `UPDATE rooms SET
            status = 'closed',
            close_reason = ?,
            revision = revision + 1,
            updated_at = ?
           WHERE code = ? AND status != 'closed'`,
        )
        .bind(reason, Date.now(), String(code || '').toUpperCase())
        .run();
      return (result.meta?.changes ?? 0) > 0;
    },

    async listQueue() {
      const rows = await db
        .prepare('SELECT * FROM queue ORDER BY since ASC LIMIT 50')
        .all();
      return (rows.results || []).map((row) =>
        rowToQueue({
          userId: row.user_id,
          name: row.name,
          photo: row.photo,
          since: row.since,
        }),
      );
    },

    async getQueueEntry(userId) {
      const row = await db
        .prepare('SELECT * FROM queue WHERE user_id = ?')
        .bind(String(userId))
        .first();
      return row
        ? rowToQueue({
            userId: row.user_id,
            name: row.name,
            photo: row.photo,
            since: row.since,
          })
        : null;
    },

    async addQueue(entry) {
      await db
        .prepare(
          `INSERT INTO queue (user_id, name, photo, since)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             name = excluded.name,
             photo = excluded.photo,
             since = excluded.since`,
        )
        .bind(String(entry.userId), entry.name, entry.photo, entry.since)
        .run();
    },

    async removeQueue(userId) {
      const result = await db
        .prepare('DELETE FROM queue WHERE user_id = ?')
        .bind(String(userId))
        .run();
      return (result.meta?.changes ?? 0) > 0;
    },

    async pruneQueue(before) {
      await db.prepare('DELETE FROM queue WHERE since < ?').bind(before).run();
    },

    async listStaleRooms(before) {
      const rows = await db
        .prepare(`SELECT * FROM rooms WHERE status != 'closed' AND updated_at < ?`)
        .bind(before)
        .all();
      return (rows.results || []).map((row) => rowToRoom(parseRoom(row)));
    },

    async deleteClosedRooms(before) {
      await db
        .prepare(`DELETE FROM rooms WHERE status = 'closed' AND updated_at < ?`)
        .bind(before)
        .run();
    },
  };
}
