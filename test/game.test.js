import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyMove,
  botChooseMove,
  canWin,
  createInitialState,
  randomMove,
  totalCones,
  validateMove,
} from '../web/game.js';

test('начальная позиция: 5×5 = 25 шишек', () => {
  const state = createInitialState();
  assert.equal(state.rows.length, 5);
  assert.equal(totalCones(state.rows), 25);
  assert.equal(state.status, 'playing');
  assert.equal(state.turn, 0);
});

test('легальный ход убирает выбранные шишки и передаёт ход', () => {
  const state = createInitialState();
  const next = applyMove(state, 2, [0, 2, 4]);
  assert.equal(totalCones(next.rows), 22);
  assert.equal(next.rows[2][0], 0);
  assert.equal(next.rows[2][1], 1);
  assert.equal(next.turn, 1);
  assert.deepEqual(next.lastMove, { player: 0, row: 2, count: 3, indexes: [0, 2, 4] });
  assert.equal(next.taken[0], 3);
  // Исходное состояние не мутировано.
  assert.equal(totalCones(state.rows), 25);
});

test('нельзя брать шишки из разных рядов или повторно', () => {
  const state = createInitialState();
  state.rows[0][1] = 0;
  assert.equal(validateMove(state, 0, [1]).error, 'cone_already_taken');
  assert.equal(validateMove(state, 0, [0, 0]).error, 'duplicate_index');
  assert.equal(validateMove(state, 9, [0]).error, 'bad_row');
  assert.equal(validateMove(state, 0, []).error, 'empty_move');
});

test('последнюю шишку брать нельзя', () => {
  const state = createInitialState();
  state.rows = [
    [1, 1, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ];
  assert.equal(validateMove(state, 0, [0, 1]).error, 'last_cone');
  // Взять одну из двух — можно, и это победа.
  const next = applyMove(state, 0, [0]);
  assert.equal(totalCones(next.rows), 1);
  assert.equal(next.status, 'finished');
  assert.equal(next.winner, 0);
});

test('игра заканчивается, когда осталась одна шишка', () => {
  let state = createInitialState();
  // Разбираем всё, кроме последней, легальными ходами.
  while (state.status === 'playing') {
    const move = randomMove(state.rows);
    assert.ok(move, 'должен существовать легальный ход');
    const next = applyMove(state, move.row, move.indexes);
    assert.equal(next.turn, next.status === 'finished' ? next.winner : 1 - state.turn);
    state = next;
  }
  assert.equal(totalCones(state.rows), 1);
  assert.ok(state.winner === 0 || state.winner === 1);
  assert.equal(state.moveCount > 0, true);
});

test('бот всегда делает легальный ход', () => {
  for (const difficulty of ['easy', 'normal', 'hard']) {
    let state = createInitialState();
    for (let i = 0; i < 30; i += 1) {
      const move = botChooseMove(state.rows, { difficulty });
      assert.ok(move);
      assert.equal(validateMove(state, move.row, move.indexes).ok, true);
      state = applyMove(state, move.row, move.indexes);
      if (state.status !== 'playing') break;
    }
  }
});

test('мизерный ним: позиции из одних единиц', () => {
  assert.equal(canWin([1]), false);
  assert.equal(canWin([1, 1]), true);
  assert.equal(canWin([1, 1, 1]), false);
  assert.equal(canWin([1, 1, 1, 1]), true);
  assert.equal(canWin([5, 5, 5, 5, 5]), true);
  assert.equal(canWin([2, 2]), false);
  assert.equal(canWin([2, 3]), true);
});

test('идеальный бот оставляет сопернику проигрышную позицию', () => {
  const state = createInitialState();
  const move = botChooseMove(state.rows, { difficulty: 'hard' });
  const next = applyMove(state, move.row, move.indexes);
  const counts = next.rows.map((line) => line.reduce((sum, cell) => sum + cell, 0));
  assert.equal(canWin(counts), false);
});
