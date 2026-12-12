/** Преобразование между объектом комнаты и строкой SQLite. Чистые функции. */

export function toMillis(value) {
  if (value instanceof Date) return value.getTime();
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  // Serverless хранит секунды, D1 — миллисекунды.
  return number > 1e12 ? number : number * 1000;
}

export function rowToRoom(row) {
  return {
    code: row.code,
    status: row.status,
    rows: row.rows,
    turn: row.turn,
    winner: row.winner ?? null,
    taken: row.taken,
    wins: Array.isArray(row.wins) ? row.wins : [0, 0],
    lastMove: row.lastMove ?? null,
    moveCount: row.moveCount,
    round: row.round,
    revision: row.revision,
    rematch: [Boolean(row.rematch0), Boolean(row.rematch1)],
    p0: {
      id: row.p0Id,
      name: row.p0Name,
      photo: row.p0Photo || null,
    },
    p1: row.p1Id
      ? {
          id: row.p1Id,
          name: row.p1Name,
          photo: row.p1Photo || null,
        }
      : null,
    closeReason: row.closeReason || null,
    createdAt: toMillis(row.createdAt),
    updatedAt: toMillis(row.updatedAt),
  };
}

export function roomToRow(room) {
  return {
    code: room.code,
    status: room.status,
    rows: room.rows,
    turn: room.turn,
    winner: room.winner,
    taken: room.taken,
    wins: room.wins || [0, 0],
    lastMove: room.lastMove,
    moveCount: room.moveCount,
    round: room.round,
    revision: room.revision,
    rematch0: room.rematch[0],
    rematch1: room.rematch[1],
    p0Id: room.p0.id,
    p0Name: room.p0.name,
    p0Photo: room.p0.photo,
    p1Id: room.p1 ? room.p1.id : null,
    p1Name: room.p1 ? room.p1.name : null,
    p1Photo: room.p1 ? room.p1.photo : null,
    closeReason: room.closeReason,
    createdAt: new Date(room.createdAt),
    updatedAt: new Date(room.updatedAt),
  };
}

/** Поля, которые разрешено менять обычным ходом/реваншем/входом. */
export function roomUpdateValues(room) {
  const values = roomToRow(room);
  return {
    status: values.status,
    rows: values.rows,
    turn: values.turn,
    winner: values.winner,
    taken: values.taken,
    wins: values.wins,
    lastMove: values.lastMove,
    moveCount: values.moveCount,
    round: values.round,
    revision: values.revision,
    rematch0: values.rematch0,
    rematch1: values.rematch1,
    p0Name: values.p0Name,
    p0Photo: values.p0Photo,
    p1Id: values.p1Id,
    p1Name: values.p1Name,
    p1Photo: values.p1Photo,
    updatedAt: new Date(room.updatedAt),
  };
}

export function rowToQueue(row) {
  return {
    userId: row.userId,
    name: row.name,
    photo: row.photo || null,
    since: toMillis(row.since),
  };
}
