import test from 'node:test';
import assert from 'node:assert/strict';

import {
  roomToRow,
  roomUpdateValues,
  rowToQueue,
  rowToRoom,
  toMillis,
} from '../tgcloud/lib/room-record.js';

function sampleRoom() {
  return {
    code: 'ABCD',
    status: 'playing',
    rows: [
      [0, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1],
    ],
    turn: 1,
    winner: null,
    taken: [1, 0],
    wins: [2, 1],
    lastMove: { player: 0, row: 0, count: 1, indexes: [0] },
    moveCount: 1,
    round: 0,
    revision: 1,
    rematch: [true, false],
    p0: { id: 101, name: 'Алиса', photo: null },
    p1: { id: 202, name: 'Боб', photo: 'https://t.me/i/userpic/320/bob.jpg' },
    closeReason: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_010_000,
  };
}

test('комната переживает запись в строку и обратно', () => {
  const room = sampleRoom();
  const row = roomToRow(room);

  assert.equal(row.code, 'ABCD');
  assert.equal(row.p0Id, 101);
  assert.equal(row.p1Id, 202);
  assert.equal(row.p0Name, 'Алиса');
  assert.equal(row.p1Photo, 'https://t.me/i/userpic/320/bob.jpg');
  assert.deepEqual(row.rematch0, true);
  assert.deepEqual(row.rematch1, false);
  assert.deepEqual(row.wins, [2, 1]);
  assert.ok(row.createdAt instanceof Date);
  assert.equal(row.createdAt.getTime(), room.createdAt);

  assert.deepEqual(rowToRoom(row), room);
});

test('update не теряет второго игрока и не трогает неизменяемые поля', () => {
  const values = roomUpdateValues(sampleRoom());
  assert.equal(values.p1Id, 202);
  assert.equal(values.p1Name, 'Боб');
  assert.equal(values.revision, 1);
  assert.equal(values.rows.length, 5);
  assert.deepEqual(values.wins, [2, 1]);
  assert.ok(values.updatedAt instanceof Date);
  assert.equal('createdAt' in values, false);
  assert.equal('closeReason' in values, false);
  assert.equal('p0Id' in values, false);
});

test('время читается и в секундах, и в миллисекундах', () => {
  assert.equal(toMillis(1_700_000_000), 1_700_000_000_000);
  assert.equal(toMillis(1_700_000_000_000), 1_700_000_000_000);
  assert.equal(toMillis(new Date(1_700_000_000_000)), 1_700_000_000_000);
});

test('очередь читается из строки', () => {
  const entry = rowToQueue({
    userId: 7,
    name: 'Гость',
    photo: null,
    since: new Date(1_700_000_000_000),
  });
  assert.deepEqual(entry, {
    userId: 7,
    name: 'Гость',
    photo: null,
    since: 1_700_000_000_000,
  });
});
