/**
 * Логика комнат для Telegram Serverless.
 *
 * Не знает про sdk и БД: работает через маленький интерфейс репозитория,
 * поэтому её можно гонять в обычных тестах с памятью, а в проде — с SQLite.
 */
import { applyMove, createInitialState, validateMove } from './game.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;
const QUEUE_TTL_MS = 5 * 60 * 1000;
const PLAYING_IDLE_TTL_MS = 10 * 60 * 1000;
const WAITING_TTL_MS = 30 * 60 * 1000;
const FINISHED_TTL_MS = 2 * 60 * 60 * 1000;
const CLOSED_TTL_MS = 24 * 60 * 60 * 1000;

const MESSAGES = {
  not_found: 'Такого стола нет. Проверь код.',
  room_full: 'За этим столом уже играют двое.',
  unauthorized: 'Открой игру через Telegram.',
  game_over: 'Игра уже закончена.',
  not_playing: 'Соперник ещё не сел за стол.',
  not_your_turn: 'Сейчас не твой ход.',
  no_room: 'Ты сейчас не за столом.',
  last_cone: 'Последнюю шишку брать нельзя.',
  empty_move: 'Выбери хотя бы одну шишку.',
  bad_row: 'Такого ряда нет.',
  bad_index: 'Такой шишки нет.',
  duplicate_index: 'Шишка выбрана дважды.',
  cone_already_taken: 'Эту шишку уже забрали.',
  not_finished: 'Игра ещё идёт.',
  stale: 'Поле уже обновилось — попробуй ещё раз.',
  busy: 'Слишком много столов. Попробуй позже.',
};

export class ServiceError extends Error {
  constructor(code, message) {
    super(message || MESSAGES[code] || 'Что-то пошло не так.');
    this.name = 'ServiceError';
    this.code = code;
  }
}

export function normalizeCode(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function randomCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

function sameId(a, b) {
  return a !== null && a !== undefined && b !== null && b !== undefined && String(a) === String(b);
}

function seatOf(room, userId) {
  if (sameId(room.p0?.id, userId)) return 0;
  if (sameId(room.p1?.id, userId)) return 1;
  return -1;
}

function toPlayer(user) {
  return {
    id: user.id,
    name: String(user.name || 'Игрок').slice(0, 24),
    photo: user.photo || null,
  };
}

function stateFromRoom(room) {
  return {
    rows: room.rows,
    turn: room.turn,
    status: room.status,
    winner: room.winner,
    taken: room.taken,
    lastMove: room.lastMove,
    moveCount: room.moveCount,
  };
}

export function snapshot(room, viewerId) {
  const you = seatOf(room, viewerId);
  return {
    code: room.code,
    status: room.status,
    you,
    players: [
      room.p0 ? { name: room.p0.name, photo: room.p0.photo || null, connected: true } : null,
      room.p1 ? { name: room.p1.name, photo: room.p1.photo || null, connected: true } : null,
    ],
    rows: room.rows,
    turn: room.turn,
    taken: room.taken,
    wins: (room.wins || [0, 0]).slice(),
    lastMove: room.lastMove,
    winner: room.winner,
    moveCount: room.moveCount,
    rematch: room.rematch.slice(),
    round: room.round,
    revision: room.revision,
  };
}

function makeRoom(p0, p1, status) {
  const state = createInitialState(0);
  return {
    code: '',
    status,
    rows: state.rows,
    turn: state.turn,
    winner: null,
    taken: state.taken,
    wins: [0, 0],
    lastMove: null,
    moveCount: 0,
    round: 0,
    revision: 0,
    rematch: [false, false],
    p0,
    p1,
    closeReason: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

async function insertWithCode(repo, room) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    room.code = randomCode();
    if (await repo.insertRoom(room)) return true;
  }
  return false;
}

async function leaveInternal(repo, userId) {
  const room = await repo.findActiveRoomForUser(userId);
  if (room) await repo.closeRoom(room.code, 'left');
  await repo.removeQueue(userId);
}

/* ------------------------------------------------------------------ */
/*  Действия                                                           */
/* ------------------------------------------------------------------ */

export async function createRoom(repo, user) {
  await leaveInternal(repo, user.id);
  const room = makeRoom(toPlayer(user), null, 'waiting');
  if (!(await insertWithCode(repo, room))) throw new ServiceError('busy');
  return { room: snapshot(room, user.id) };
}

export async function joinRoom(repo, user, rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) throw new ServiceError('not_found');

  const target = await repo.getRoom(code);
  if (!target || target.status === 'closed') throw new ServiceError('not_found');

  if (seatOf(target, user.id) >= 0) {
    return { room: snapshot(target, user.id) };
  }
  if (target.p1) throw new ServiceError('room_full');
  if (target.status !== 'waiting') throw new ServiceError('not_playing');

  await leaveInternal(repo, user.id);

  const updated = {
    ...target,
    p1: toPlayer(user),
    status: 'playing',
    revision: target.revision + 1,
    updatedAt: Date.now(),
  };
  if (!(await repo.updateRoom(updated, target.revision))) {
    throw new ServiceError('room_full');
  }
  return { room: snapshot(updated, user.id) };
}

export async function quickMatch(repo, user) {
  await leaveInternal(repo, user.id);
  await repo.pruneQueue(Date.now() - QUEUE_TTL_MS);

  const candidates = await repo.listQueue();
  for (const candidate of candidates) {
    if (sameId(candidate.userId, user.id)) continue;

    // Если игрок уже успел создать стол, очередь устарела.
    const busy = await repo.findActiveRoomForUser(candidate.userId);
    if (busy) {
      await repo.removeQueue(candidate.userId);
      continue;
    }

    const claimed = await repo.removeQueue(candidate.userId);
    if (!claimed) continue;

    const room = makeRoom(
      { id: candidate.userId, name: candidate.name, photo: candidate.photo || null },
      toPlayer(user),
      'playing',
    );
    if (await insertWithCode(repo, room)) {
      return { room: snapshot(room, user.id) };
    }
  }

  await repo.addQueue({
    userId: user.id,
    name: toPlayer(user).name,
    photo: user.photo || null,
    since: Date.now(),
  });
  return { queued: true };
}

export async function cancelQuick(repo, user) {
  await repo.removeQueue(user.id);
  return { ok: true };
}

export async function move(repo, user, input = {}) {
  const code = normalizeCode(input.code);
  const room = await repo.getRoom(code);
  if (!room || room.status === 'closed') throw new ServiceError('not_found');

  const seat = seatOf(room, user.id);
  if (seat < 0) throw new ServiceError('no_room');
  if (!room.p1) throw new ServiceError('not_playing');
  if (room.status !== 'playing') throw new ServiceError('game_over');
  if (room.turn !== seat) throw new ServiceError('not_your_turn');

  const state = stateFromRoom(room);
  const check = validateMove(state, input.row, input.indexes);
  if (!check.ok) throw new ServiceError(check.error);

  const next = applyMove(state, input.row, check.indexes);
  const wins = (room.wins || [0, 0]).slice();
  if (next.status === 'finished') wins[next.winner] += 1;
  const updated = {
    ...room,
    rows: next.rows,
    turn: next.turn,
    status: next.status,
    winner: next.winner,
    taken: next.taken,
    wins,
    lastMove: next.lastMove,
    moveCount: next.moveCount,
    rematch: [false, false],
    revision: room.revision + 1,
    updatedAt: Date.now(),
  };

  if (!(await repo.updateRoom(updated, room.revision))) {
    throw new ServiceError('stale');
  }
  return { room: snapshot(updated, user.id) };
}

export async function rematch(repo, user, rawCode) {
  const code = normalizeCode(rawCode);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const room = await repo.getRoom(code);
    if (!room || room.status === 'closed') throw new ServiceError('not_found');

    const seat = seatOf(room, user.id);
    if (seat < 0) throw new ServiceError('no_room');
    if (!room.p1) throw new ServiceError('not_playing');
    if (room.status === 'playing' && room.round > 0 && room.moveCount === 0) {
      // Кто-то уже нажал «ещё раз» и стол перезапустился.
      return { room: snapshot(room, user.id) };
    }
    if (room.status !== 'finished') throw new ServiceError('not_finished');
    if (room.rematch[seat]) return { room: snapshot(room, user.id) };

    const voted = {
      ...room,
      rematch: room.rematch.slice(),
      revision: room.revision + 1,
      updatedAt: Date.now(),
    };
    voted.rematch[seat] = true;

    if (!(await repo.updateRoom(voted, room.revision))) continue;

    if (!(voted.rematch[0] && voted.rematch[1])) {
      return { room: snapshot(voted, user.id) };
    }

    const fresh = createInitialState((voted.round + 1) % 2);
    const next = {
      ...voted,
      rows: fresh.rows,
      turn: fresh.turn,
      status: 'playing',
      winner: null,
      taken: [0, 0],
      lastMove: null,
      moveCount: 0,
      round: voted.round + 1,
      rematch: [false, false],
      revision: voted.revision + 1,
      updatedAt: Date.now(),
    };
    if (await repo.updateRoom(next, voted.revision)) {
      return { room: snapshot(next, user.id) };
    }
  }

  throw new ServiceError('stale');
}

export async function leave(repo, user) {
  await leaveInternal(repo, user.id);
  return { ok: true };
}

export async function getState(repo, user, input = {}) {
  const code = normalizeCode(input.code);

  if (code) {
    const room = await repo.getRoom(code);
    if (!room) return { room: null, gone: true };
    if (seatOf(room, user.id) < 0) return { room: null, gone: true };
    if (room.status === 'closed') {
      return { room: null, closed: true, reason: room.closeReason || 'left' };
    }
    return { room: snapshot(room, user.id) };
  }

  const active = await repo.findActiveRoomForUser(user.id);
  if (active) return { room: snapshot(active, user.id) };

  const queued = await repo.getQueueEntry(user.id);
  return { room: null, queued: Boolean(queued) };
}

/**
 * Периодическая уборка: брошенные столы, мусор в очереди, старые закрытые.
 * У Serverless нет presence, поэтому «брошенность» определяется по давности
 * последнего хода: 10 минут для идущей партии и 30 минут для ожидания.
 */
export async function cleanup(repo, options = {}) {
  const now = Date.now();
  const playingTtl = options.playingTtlMs ?? PLAYING_IDLE_TTL_MS;
  const waitingTtl = options.waitingTtlMs ?? WAITING_TTL_MS;
  const finishedTtl = options.finishedTtlMs ?? FINISHED_TTL_MS;
  const closedTtl = options.closedTtlMs ?? CLOSED_TTL_MS;

  const candidates = await repo.listStaleRooms(now - playingTtl);
  let closed = 0;
  for (const room of candidates) {
    const age = now - room.updatedAt;
    const ttl =
      room.status === 'playing' ? playingTtl : room.status === 'waiting' ? waitingTtl : finishedTtl;
    if (age >= ttl) {
      await repo.closeRoom(room.code, 'expired');
      closed += 1;
    }
  }

  await repo.pruneQueue(now - 10 * 60 * 1000);
  await repo.deleteClosedRooms(now - closedTtl);

  return { closed };
}
