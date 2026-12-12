import { applyMove, createInitialState, validateMove } from '../web/game.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

/**
 * Комнаты и очередь случайного подбора. Ничего не знает про WebSocket:
 * каждому игроку соответствует функция send(payload).
 */
export class Hub {
  constructor(options = {}) {
    this.reconnectMs = options.reconnectMs ?? 1000 * 120;
    this.roomTtlMs = options.roomTtlMs ?? 1000 * 60 * 60;
    this.maxRooms = options.maxRooms ?? 2000;
    this.rooms = new Map();
    this.byUser = new Map();
    this.queue = [];
  }

  /* ---------------------------------------------------------------- */
  /*  Публичное API                                                    */
  /* ---------------------------------------------------------------- */

  createRoom(user) {
    this.leave(user.id);
    this.cancelQuick(user.id);
    if (this.rooms.size >= this.maxRooms) return { ok: false, error: 'busy' };

    const room = this.makeRoom(user);
    this.broadcast(room);
    return { ok: true, room };
  }

  join(code, user) {
    const normalized = String(code || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 8);
    if (!normalized) return { ok: false, error: 'not_found' };

    const room = this.rooms.get(normalized);
    if (!room || room.closed) return { ok: false, error: 'not_found' };

    const current = this.roomOf(user.id);
    if (current && current.code !== normalized) this.leave(user.id);

    this.cancelQuick(user.id);

    const seat = room.players.findIndex((player) => player && player.id === user.id);
    if (seat !== -1) {
      // Возвращение за стол: обновляем канал и снимаем таймер отключения.
      const player = room.players[seat];
      player.send = user.send;
      player.connected = true;
      player.name = user.name || player.name;
      player.photo = user.photo || player.photo;
      this.clearTimer(room, 'reconnectTimer');
      this.broadcast(room);
      if (room.players.some((entry) => entry && !entry.connected)) {
        this.scheduleReconnectClose(room);
      }
      return { ok: true, room, rejoin: true };
    }

    if (room.players[1] !== null) return { ok: false, error: 'room_full' };
    if (room.players[0] && !room.players[0].connected) {
      // Создатель ещё не вернулся — не занимаем его место.
      return { ok: false, error: 'room_orphaned' };
    }

    const player = this.makePlayer(user);
    room.players[1] = player;
    this.byUser.set(player.id, room.code);
    this.touch(room);
    this.broadcast(room);
    return { ok: true, room };
  }

  quick(user) {
    this.leave(user.id);
    this.cancelQuick(user.id);
    this.pruneQueue();

    while (this.queue.length > 0) {
      const candidate = this.queue.shift();
      if (!candidate || candidate.id === user.id) continue;
      const room = this.makeRoom(candidate);
      room.players[1] = this.makePlayer(user);
      this.byUser.set(user.id, room.code);
      this.touch(room);
      this.broadcast(room);
      return { ok: true, room };
    }

    this.queue.push({ ...this.makePlayer(user), since: Date.now() });
    this.safeSend(user, { t: 'queued', position: this.queue.length });
    return { ok: true, queued: true };
  }

  cancelQuick(userId) {
    const before = this.queue.length;
    this.queue = this.queue.filter((player) => player.id !== userId);
    return { ok: true, removed: before !== this.queue.length };
  }

  move(userId, row, indexes) {
    const room = this.roomOf(userId);
    if (!room) return { ok: false, error: 'no_room' };
    if (room.players[1] === null) return { ok: false, error: 'not_playing' };
    if (!room.players[0]?.connected || !room.players[1]?.connected) {
      return { ok: false, error: 'opponent_offline' };
    }
    if (room.game.status !== 'playing') return { ok: false, error: 'game_over' };

    const seat = room.players.findIndex((player) => player && player.id === userId);
    if (seat === -1) return { ok: false, error: 'no_room' };
    if (room.game.turn !== seat) return { ok: false, error: 'not_your_turn' };

    const check = validateMove(room.game, row, indexes);
    if (!check.ok) return { ok: false, error: check.error };

    room.game = applyMove(room.game, row, check.indexes);
    room.rematch = [false, false];
    this.touch(room);
    if (room.game.status === 'finished') {
      room.wins[room.game.winner] += 1;
      this.scheduleTtl(room);
    }
    this.broadcast(room);
    return { ok: true, room };
  }

  rematch(userId) {
    const room = this.roomOf(userId);
    if (!room) return { ok: false, error: 'no_room' };
    if (room.players[1] === null) return { ok: false, error: 'not_playing' };
    if (room.game.status !== 'finished') return { ok: false, error: 'not_finished' };

    const seat = room.players.findIndex((player) => player && player.id === userId);
    if (seat === -1) return { ok: false, error: 'no_room' };

    room.rematch[seat] = true;
    if (room.rematch[0] && room.rematch[1]) {
      room.round += 1;
      room.game = createInitialState(room.round % 2);
      room.rematch = [false, false];
      this.clearTimer(room, 'ttlTimer');
    }
    this.touch(room);
    this.broadcast(room);
    return { ok: true, room };
  }

  leave(userId) {
    this.cancelQuick(userId);
    const room = this.roomOf(userId);
    if (!room) return { ok: true };

    const seat = room.players.findIndex((player) => player && player.id === userId);
    if (seat !== -1) room.players[seat] = null;
    this.byUser.delete(userId);

    const other = room.players.find(Boolean);
    this.closeRoom(room, 'left', { notify: other ? [other] : [] });
    return { ok: true };
  }

  /** Игрок пропал: помечаем и даём время вернуться. */
  disconnect(userId) {
    this.cancelQuick(userId);
    const room = this.roomOf(userId);
    if (!room) return;

    const player = room.players.find((entry) => entry && entry.id === userId);
    if (!player || !player.connected) return;

    player.connected = false;
    player.send = null;
    this.broadcast(room);
    this.scheduleReconnectClose(room);
  }

  activeRoom(userId) {
    const room = this.roomOf(userId);
    if (!room || room.closed) return null;
    return room.code;
  }

  roomOf(userId) {
    const code = this.byUser.get(userId);
    if (!code) return null;
    return this.rooms.get(code) || null;
  }

  describe(code) {
    const room = this.rooms.get(String(code || '').toUpperCase());
    return room ? this.snapshot(room, null) : null;
  }

  dispose() {
    for (const room of this.rooms.values()) {
      this.clearTimer(room, 'reconnectTimer');
      this.clearTimer(room, 'ttlTimer');
    }
    this.rooms.clear();
    this.byUser.clear();
    this.queue = [];
  }

  /* ---------------------------------------------------------------- */
  /*  Внутреннее                                                       */
  /* ---------------------------------------------------------------- */

  makePlayer(user) {
    return {
      id: user.id,
      name: user.name || 'Игрок',
      photo: user.photo || null,
      send: user.send || null,
      connected: true,
    };
  }

  makeRoom(firstUser) {
    const code = this.generateCode();
    const room = {
      code,
      players: [this.makePlayer(firstUser), null],
      game: createInitialState(0),
      wins: [0, 0],
      rematch: [false, false],
      round: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      closed: false,
      reconnectTimer: null,
      ttlTimer: null,
    };
    this.rooms.set(code, room);
    this.byUser.set(room.players[0].id, code);
    return room;
  }

  generateCode() {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i += 1) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    // Практически недостижимо, но пусть будет.
    return `${Date.now().toString(36).toUpperCase().slice(-5)}`;
  }

  touch(room) {
    room.updatedAt = Date.now();
  }

  snapshot(room, viewerId) {
    const you = viewerId ? room.players.findIndex((player) => player && player.id === viewerId) : -1;
    return {
      code: room.code,
      status: room.players[1] === null ? 'waiting' : room.game.status,
      you,
      players: room.players.map((player) =>
        player
          ? { name: player.name, photo: player.photo, connected: player.connected }
          : null,
      ),
      rows: room.game.rows,
      turn: room.game.turn,
      taken: room.game.taken,
      lastMove: room.game.lastMove,
      winner: room.game.winner,
      moveCount: room.game.moveCount,
      wins: room.wins.slice(),
      rematch: room.rematch.slice(),
      round: room.round,
    };
  }

  broadcast(room) {
    if (room.closed) return;
    for (const player of room.players) {
      if (!player) continue;
      this.safeSend(player, { t: 'state', room: this.snapshot(room, player.id) });
    }
  }

  safeSend(player, payload) {
    if (!player || typeof player.send !== 'function') return;
    try {
      player.send(payload);
    } catch {
      // Канал уже закрыт — этим занимается disconnect.
    }
  }

  closeRoom(room, reason, options = {}) {
    if (room.closed) return;
    room.closed = true;
    this.clearTimer(room, 'reconnectTimer');
    this.clearTimer(room, 'ttlTimer');
    this.rooms.delete(room.code);
    for (const player of room.players) {
      if (player) this.byUser.delete(player.id);
    }
    if (!options.quiet) {
      const targets = options.notify || room.players.filter(Boolean);
      for (const player of targets) this.safeSend(player, { t: 'room_closed', reason });
    }
  }

  scheduleReconnectClose(room) {
    this.clearTimer(room, 'reconnectTimer');
    room.reconnectTimer = setTimeout(() => {
      if (room.closed) return;
      if (room.players.every((player) => player && player.connected)) return;
      this.closeRoom(room, 'timeout');
    }, this.reconnectMs);
    room.reconnectTimer.unref?.();
  }

  scheduleTtl(room) {
    this.clearTimer(room, 'ttlTimer');
    room.ttlTimer = setTimeout(() => {
      if (!room.closed) this.closeRoom(room, 'expired');
    }, this.roomTtlMs);
    room.ttlTimer.unref?.();
  }

  clearTimer(room, key) {
    if (room[key]) {
      clearTimeout(room[key]);
      room[key] = null;
    }
  }

  pruneQueue() {
    const cutoff = Date.now() - 1000 * 60 * 5;
    this.queue = this.queue.filter((player) => player.since >= cutoff && player.send);
  }
}
