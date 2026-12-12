/**
 * Репозиторий в памяти — для тестов и локального эмулятора Serverless.
 * Повторяет интерфейс tgcloud/lib/repo.js.
 */
export function createMemoryRepo() {
  const rooms = new Map();
  const queue = new Map();
  const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

  return {
    _rooms: rooms,
    _queue: queue,

    async getRoom(code) {
      const room = rooms.get(String(code || '').toUpperCase());
      return room ? clone(room) : null;
    },

    async findActiveRoomForUser(userId) {
      const found = [...rooms.values()]
        .filter(
          (room) =>
            room.status !== 'closed' &&
            (String(room.p0?.id) === String(userId) || String(room.p1?.id) === String(userId)),
        )
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return found[0] ? clone(found[0]) : null;
    },

    async insertRoom(room) {
      if (rooms.has(room.code)) return false;
      rooms.set(room.code, clone(room));
      return true;
    },

    async updateRoom(room, expectedRevision) {
      const current = rooms.get(room.code);
      if (!current || current.status === 'closed' || current.revision !== expectedRevision) {
        return false;
      }
      rooms.set(room.code, clone(room));
      return true;
    },

    async closeRoom(code, reason) {
      const room = rooms.get(String(code || '').toUpperCase());
      if (!room || room.status === 'closed') return false;
      room.status = 'closed';
      room.closeReason = reason;
      room.revision += 1;
      room.updatedAt = Date.now();
      return true;
    },

    async listQueue() {
      return [...queue.values()].sort((a, b) => a.since - b.since).map(clone);
    },

    async getQueueEntry(userId) {
      const entry = queue.get(String(userId));
      return entry ? clone(entry) : null;
    },

    async addQueue(entry) {
      queue.set(String(entry.userId), clone(entry));
    },

    async removeQueue(userId) {
      return queue.delete(String(userId));
    },

    async pruneQueue(before) {
      for (const [key, entry] of queue) {
        if (entry.since < before) queue.delete(key);
      }
    },

    async listStaleRooms(before) {
      return [...rooms.values()]
        .filter((room) => room.status !== 'closed' && room.updatedAt < before)
        .map(clone);
    },

    async deleteClosedRooms(before) {
      for (const [code, room] of rooms) {
        if (room.status === 'closed' && room.updatedAt < before) rooms.delete(code);
      }
    },
  };
}
