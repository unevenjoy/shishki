import { db } from 'sdk';
import { and, asc, desc, eq, lt, ne, or, sql } from 'sdk/db';
import { queue, rooms } from '../schema.js';
import { roomUpdateValues, roomToRow, rowToQueue, rowToRoom } from './room-record.js';

/** SQLite-репозиторий для tgcloud. Интерфейс совпадает с server/memory-repo.js. */
export const repo = {
  async getRoom(code) {
    const row = await db
      .select()
      .from(rooms)
      .where(eq(rooms.code, String(code || '').toUpperCase()))
      .get();
    return row ? rowToRoom(row) : null;
  },

  async findActiveRoomForUser(userId) {
    const row = await db
      .select()
      .from(rooms)
      .where(
        and(
          ne(rooms.status, 'closed'),
          or(eq(rooms.p0Id, userId), eq(rooms.p1Id, userId)),
        ),
      )
      .orderBy(desc(rooms.updatedAt))
      .limit(1)
      .get();
    return row ? rowToRoom(row) : null;
  },

  async insertRoom(room) {
    try {
      await db.insert(rooms).values(roomToRow(room)).run();
      return true;
    } catch (error) {
      // Коллизия кода стола — сервис попробует другой. Остальное — настоящая ошибка.
      if (/unique|constraint/i.test(String(error?.message || error))) return false;
      throw error;
    }
  },

  async updateRoom(room, expectedRevision) {
    const result = await db
      .update(rooms)
      .set(roomUpdateValues(room))
      .where(
        and(
          eq(rooms.code, room.code),
          eq(rooms.revision, expectedRevision),
          ne(rooms.status, 'closed'),
        ),
      )
      .run();
    return result.rowsAffected > 0;
  },

  async closeRoom(code, reason) {
    const result = await db
      .update(rooms)
      .set({
        status: 'closed',
        closeReason: reason,
        revision: sql`${rooms.revision} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(rooms.code, String(code || '').toUpperCase()), ne(rooms.status, 'closed')))
      .run();
    return result.rowsAffected > 0;
  },

  async listQueue() {
    const rows = await db
      .select()
      .from(queue)
      .orderBy(asc(queue.since))
      .limit(50)
      .all();
    return rows.map(rowToQueue);
  },

  async getQueueEntry(userId) {
    const row = await db.select().from(queue).where(eq(queue.userId, userId)).get();
    return row ? rowToQueue(row) : null;
  },

  async addQueue(entry) {
    await db
      .insert(queue)
      .values({
        userId: entry.userId,
        name: entry.name,
        photo: entry.photo,
        since: new Date(entry.since),
      })
      .onConflictDoUpdate({
        target: queue.userId,
        set: {
          name: entry.name,
          photo: entry.photo,
          since: new Date(entry.since),
        },
      })
      .run();
  },

  async removeQueue(userId) {
    const result = await db.delete(queue).where(eq(queue.userId, userId)).run();
    return result.rowsAffected > 0;
  },

  async pruneQueue(before) {
    await db.delete(queue).where(lt(queue.since, new Date(before))).run();
  },

  async listStaleRooms(before) {
    const rows = await db
      .select()
      .from(rooms)
      .where(and(ne(rooms.status, 'closed'), lt(rooms.updatedAt, new Date(before))))
      .all();
    return rows.map(rowToRoom);
  },

  async deleteClosedRooms(before) {
    await db
      .delete(rooms)
      .where(and(eq(rooms.status, 'closed'), lt(rooms.updatedAt, new Date(before))))
      .run();
  },
};
