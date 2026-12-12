import test from 'node:test';
import assert from 'node:assert/strict';

import { Hub } from '../server/rooms.js';
import { randomMove, totalCones } from '../web/game.js';

function makeUser(id, name = id) {
  const outbox = [];
  return {
    id,
    name,
    photo: null,
    outbox,
    send: (payload) => outbox.push(payload),
  };
}

function lastState(user) {
  const states = user.outbox.filter((message) => message.t === 'state');
  return states.at(-1)?.room;
}

test('комната: создание, вход по коду и персонализация', () => {
  const hub = new Hub();
  const alice = makeUser('a', 'Алиса');
  const bob = makeUser('b', 'Боб');

  const created = hub.createRoom(alice);
  assert.equal(created.ok, true);
  const code = created.room.code;
  assert.equal(code.length, 4);

  assert.equal(lastState(alice).status, 'waiting');
  assert.equal(lastState(alice).you, 0);
  assert.equal(lastState(alice).players[1], null);

  assert.equal(hub.join('ZZZZ', bob).error, 'not_found');
  assert.equal(hub.join(code, bob).ok, true);

  assert.equal(lastState(alice).status, 'playing');
  assert.equal(lastState(alice).you, 0);
  assert.equal(lastState(bob).you, 1);
  assert.equal(lastState(bob).players[0].name, 'Алиса');

  assert.equal(hub.join(code, makeUser('c')).error, 'room_full');
  hub.dispose();
});

test('ходы: очередь, ошибки и мизерный финал', () => {
  const hub = new Hub();
  const alice = makeUser('a', 'Алиса');
  const bob = makeUser('b', 'Боб');
  const code = hub.createRoom(alice).room.code;
  hub.join(code, bob);

  assert.equal(hub.move('b', 0, [0]).error, 'not_your_turn');
  assert.equal(hub.move('a', 0, [0, 1]).ok, true);
  assert.equal(hub.move('a', 1, [0]).error, 'not_your_turn');
  assert.equal(hub.move('b', 0, [0]).error, 'cone_already_taken');

  const room = hub.roomOf('a');
  let guard = 0;
  while (room.game.status === 'playing' && guard < 60) {
    const move = randomMove(room.game.rows);
    assert.ok(move);
    const result = hub.move(room.players[room.game.turn].id, move.row, move.indexes);
    assert.equal(result.ok, true);
    guard += 1;
  }

  assert.equal(room.game.status, 'finished');
  assert.equal(totalCones(room.game.rows), 1);
  const winner = room.game.winner;
  assert.ok(winner === 0 || winner === 1);
  assert.equal(lastState(alice).status, 'finished');
  assert.equal(lastState(bob).winner, winner);
  assert.deepEqual(room.wins, winner === 0 ? [1, 0] : [0, 1]);
  assert.deepEqual(lastState(alice).wins, room.wins);

  // Реванш: нужно согласие обоих, первый ход переходит другому.
  const finishedTurn = room.round;
  const seriesWins = room.wins.slice();
  assert.equal(hub.rematch('a').ok, true);
  assert.equal(room.game.status, 'finished');
  assert.equal(hub.rematch('b').ok, true);
  assert.equal(room.game.status, 'playing');
  assert.equal(room.round, finishedTurn + 1);
  assert.equal(room.game.turn, 1);
  assert.equal(room.game.taken[0], 0);
  assert.deepEqual(room.wins, seriesWins);
  hub.dispose();
});

test('случайный соперник: очередь и подбор пары', () => {
  const hub = new Hub();
  const alice = makeUser('a', 'Алиса');
  const bob = makeUser('b', 'Боб');

  assert.equal(hub.quick(alice).queued, true);
  assert.equal(alice.outbox.at(-1).t, 'queued');

  const matched = hub.quick(bob);
  assert.equal(matched.ok, true);
  assert.equal(matched.queued, undefined);
  assert.equal(hub.roomOf('a').code, hub.roomOf('b').code);
  assert.equal(lastState(alice).status, 'playing');
  assert.equal(lastState(alice).you, 0);
  assert.equal(lastState(bob).you, 1);

  // Отмена поиска, пока соперник не найден.
  const carol = makeUser('c');
  hub.quick(carol);
  hub.cancelQuick('c');
  assert.equal(hub.queue.length, 0);
  hub.dispose();
});

test('разрыв связи и возвращение за стол', () => {
  const hub = new Hub({ reconnectMs: 60_000 });
  const alice = makeUser('a', 'Алиса');
  const bob = makeUser('b', 'Боб');
  const code = hub.createRoom(alice).room.code;
  hub.join(code, bob);

  hub.disconnect('b');
  assert.equal(lastState(alice).players[1].connected, false);
  assert.equal(hub.move('a', 0, [0]).error, 'opponent_offline');

  const bobAgain = makeUser('b', 'Боб');
  const back = hub.join(code, bobAgain);
  assert.equal(back.rejoin, true);
  assert.equal(lastState(alice).players[1].connected, true);
  assert.equal(hub.move('a', 0, [0]).ok, true);
  assert.equal(lastState(bobAgain).turn, 1);
  hub.dispose();
});

test('выход из комнаты закрывает стол для второго', () => {
  const hub = new Hub();
  const alice = makeUser('a', 'Алиса');
  const bob = makeUser('b', 'Боб');
  const code = hub.createRoom(alice).room.code;
  hub.join(code, bob);
  hub.leave('a');

  assert.equal(hub.roomOf('b'), null);
  assert.equal(bob.outbox.at(-1).t, 'room_closed');
  assert.equal(bob.outbox.at(-1).reason, 'left');
  hub.dispose();
});
