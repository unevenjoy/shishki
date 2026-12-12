import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  cancelQuick,
  cleanup,
  createRoom,
  getState,
  joinRoom,
  leave,
  move,
  quickMatch,
  rematch,
} from '../tgcloud/lib/service.js';
import { randomMove, totalCones } from '../web/game.js';
import { createMemoryRepo } from '../server/memory-repo.js';

const ALICE = { id: 101, name: 'Алиса', photo: null };
const BOB = { id: 202, name: 'Боб', photo: null };

async function createAndJoin(repo) {
  const created = await createRoom(repo, ALICE);
  const code = created.room.code;
  const joined = await joinRoom(repo, BOB, code);
  return { code, created, joined };
}

test('Serverless: создание стола, вход и места', async () => {
  const repo = createMemoryRepo();
  const created = await createRoom(repo, ALICE);
  assert.equal(created.room.status, 'waiting');
  assert.equal(created.room.you, 0);
  assert.equal(created.room.players[1], null);

  const joined = await joinRoom(repo, BOB, created.room.code.toLowerCase());
  assert.equal(joined.room.status, 'playing');
  assert.equal(joined.room.you, 1);
  assert.equal(joined.room.players[0].name, 'Алиса');

  await assert.rejects(() => joinRoom(repo, { id: 303, name: 'Карл' }, created.room.code), {
    code: 'room_full',
  });

  const again = await joinRoom(repo, ALICE, created.room.code);
  assert.equal(again.room.you, 0);
});

test('Serverless: ходы, запрет последней шишки и победа', async () => {
  const repo = createMemoryRepo();
  const { code } = await createAndJoin(repo);

  await assert.rejects(() => move(repo, BOB, { code, row: 0, indexes: [0] }), {
    code: 'not_your_turn',
  });

  const first = await move(repo, ALICE, { code, row: 2, indexes: [0, 2, 4] });
  assert.equal(totalCones(first.room.rows), 22);
  assert.equal(first.room.turn, 1);
  assert.equal(first.room.lastMove.count, 3);

  let view = first.room;
  let guard = 0;
  while (view.status === 'playing' && guard < 40) {
    const player = view.turn === 0 ? ALICE : BOB;
    const chosen = randomMove(view.rows);
    const result = await move(repo, player, { code, row: chosen.row, indexes: chosen.indexes });
    view = result.room;
    guard += 1;
  }

  assert.equal(view.status, 'finished');
  assert.equal(totalCones(view.rows), 1);
  assert.ok(view.winner === 0 || view.winner === 1);
  const series = view.winner === 0 ? [1, 0] : [0, 1];
  assert.deepEqual(view.wins, series);

  // Второй соглашается на реванш — поле очищается, ход переходит другому.
  const one = await rematch(repo, ALICE, code);
  assert.equal(one.room.status, 'finished');
  assert.equal(one.room.rematch[0], true);
  const two = await rematch(repo, BOB, code);
  assert.equal(two.room.status, 'playing');
  assert.equal(two.room.moveCount, 0);
  assert.equal(two.room.turn, 1);
  assert.deepEqual(two.room.taken, [0, 0]);
  assert.deepEqual(two.room.wins, series);
});

test('Serverless: одновременные ходы не применяются дважды', async () => {
  const repo = createMemoryRepo();
  const { code } = await createAndJoin(repo);

  const results = await Promise.allSettled([
    move(repo, ALICE, { code, row: 0, indexes: [0] }),
    move(repo, ALICE, { code, row: 1, indexes: [0] }),
  ]);

  const fulfilled = results.filter((result) => result.status === 'fulfilled');
  const rejected = results.filter((result) => result.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, 'stale');

  const state = await getState(repo, ALICE, { code });
  assert.equal(state.room.moveCount, 1);
  assert.equal(totalCones(state.room.rows), 24);
});

test('Serverless: случайный подбор пары', async () => {
  const repo = createMemoryRepo();
  const first = await quickMatch(repo, ALICE);
  assert.equal(first.queued, true);

  const second = await quickMatch(repo, BOB);
  assert.ok(second.room);
  assert.equal(second.room.status, 'playing');

  const aliceView = await getState(repo, ALICE, {});
  assert.equal(aliceView.room.code, second.room.code);
  assert.equal(aliceView.room.you, 0);

  await cancelQuick(repo, BOB);
  const third = await quickMatch(repo, { id: 303, name: 'Карл' });
  assert.equal(third.queued, true);
  const queue = await repo.listQueue();
  assert.equal(queue.length, 1);
  await cancelQuick(repo, { id: 303, name: 'Карл' });
});

test('Serverless: выход закрывает стол, getState сообщает причину', async () => {
  const repo = createMemoryRepo();
  const { code } = await createAndJoin(repo);
  await leave(repo, ALICE);

  const bobView = await getState(repo, BOB, { code });
  assert.equal(bobView.room, null);
  assert.equal(bobView.closed, true);
  assert.equal(bobView.reason, 'left');

  const aliceView = await getState(repo, ALICE, {});
  assert.equal(aliceView.room, null);
});

test('Serverless: уборка брошенных столов и очереди', async () => {
  const repo = createMemoryRepo();
  const { code } = await createAndJoin(repo);

  const stored = repo._rooms.get(code);
  stored.status = 'playing';
  stored.updatedAt = Date.now() - 15 * 60 * 1000;

  repo._queue.set('999', { userId: 999, name: 'Старый', photo: null, since: Date.now() - 60 * 60 * 1000 });

  const result = await cleanup(repo);
  assert.equal(result.closed, 1);

  const view = await getState(repo, ALICE, { code });
  assert.equal(view.closed, true);
  assert.equal(view.reason, 'expired');
  assert.equal(repo._queue.size, 0);
});

test('копия правил для Serverless совпадает с web/game.js', () => {
  const web = fs.readFileSync(new URL('../web/game.js', import.meta.url), 'utf8');
  const tgcloud = fs.readFileSync(new URL('../tgcloud/lib/game.js', import.meta.url), 'utf8');
  assert.equal(tgcloud, web);
});
