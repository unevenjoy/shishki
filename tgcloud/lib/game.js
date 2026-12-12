/**
 * Правила игры «Шишки» — мизерный ним.
 *
 * 5 рядов по 5 шишек. За ход игрок берёт любое число шишек из одного
 * горизонтального ряда. Последнюю шишку брать нельзя: кто вынужден
 * её взять — проиграл. Игра заканчивается, когда на поле остаётся
 * ровно одна шишка; сделавший ход побеждает.
 *
 * Модуль не зависит от DOM и работает и в браузере, и в Node.
 */

export const ROWS = 5;
export const COLS = 5;
export const TOTAL_CONES = ROWS * COLS;

/** @typedef {{ rows: number[][], turn: number, status: 'playing'|'finished', winner: number|null, taken: number[], lastMove: null|{player:number,row:number,count:number,indexes:number[]}, moveCount: number }} GameState */

/** @returns {GameState} */
export function createInitialState(turn = 0) {
  return {
    rows: Array.from({ length: ROWS }, () => Array(COLS).fill(1)),
    turn,
    status: 'playing',
    winner: null,
    taken: [0, 0],
    lastMove: null,
    moveCount: 0,
  };
}

/** @param {number[][]} rows */
export function totalCones(rows) {
  let n = 0;
  for (const row of rows) {
    for (const cell of row) if (cell) n += 1;
  }
  return n;
}

/**
 * Проверяет ход. Возвращает нормализованный список индексов или код ошибки.
 * @param {GameState} state
 * @param {number} row
 * @param {number[]} indexes
 * @returns {{ok:true, indexes:number[]}|{ok:false, error:string}}
 */
export function validateMove(state, row, indexes) {
  if (!state || state.status !== 'playing') return { ok: false, error: 'game_over' };
  if (!Number.isInteger(row) || row < 0 || row >= ROWS) return { ok: false, error: 'bad_row' };
  if (!Array.isArray(indexes) || indexes.length === 0) return { ok: false, error: 'empty_move' };

  const seen = new Set();
  for (const index of indexes) {
    if (!Number.isInteger(index) || index < 0 || index >= COLS) return { ok: false, error: 'bad_index' };
    if (seen.has(index)) return { ok: false, error: 'duplicate_index' };
    if (!state.rows[row][index]) return { ok: false, error: 'cone_already_taken' };
    seen.add(index);
  }

  // Последнюю шишку брать нельзя — иначе брать её пришлось бы проигравшему.
  if (totalCones(state.rows) - indexes.length < 1) return { ok: false, error: 'last_cone' };

  return { ok: true, indexes: [...indexes].sort((a, b) => a - b) };
}

/**
 * Применяет проверенный ход и возвращает новое состояние.
 * @param {GameState} state
 * @param {number} row
 * @param {number[]} indexes
 * @returns {GameState}
 */
export function applyMove(state, row, indexes) {
  const check = validateMove(state, row, indexes);
  if (!check.ok) throw new Error(check.error);

  const player = state.turn;
  const rows = state.rows.map((line) => line.slice());
  for (const index of check.indexes) rows[row][index] = 0;

  const left = totalCones(rows);
  const taken = state.taken.slice();
  taken[player] += check.indexes.length;

  return {
    rows,
    turn: left === 1 ? player : 1 - player,
    status: left === 1 ? 'finished' : 'playing',
    winner: left === 1 ? player : null,
    taken,
    lastMove: { player, row, count: check.indexes.length, indexes: check.indexes },
    moveCount: state.moveCount + 1,
  };
}

/* ------------------------------------------------------------------ */
/*  Бот                                                                */
/* ------------------------------------------------------------------ */

/** @param {number[]} counts */
function countsTotal(counts) {
  return counts.reduce((a, b) => a + b, 0);
}

/** @param {number[]} counts */
function positionKey(counts) {
  return counts.filter(Boolean).sort((a, b) => a - b).join(',');
}

const winMemo = new Map();

/**
 * Побеждает ли игрок, чей сейчас ход, при идеальной игре?
 * Позиция описывается размерами рядов — порядок рядов не важен,
 * поэтому состояния мемоизируются по отсортированному набору.
 * @param {number[]} counts
 * @returns {boolean}
 */
export function canWin(counts) {
  const total = countsTotal(counts);
  if (total <= 1) return false; // брать нечего — ходящий проиграл

  const key = positionKey(counts);
  if (winMemo.has(key)) return winMemo.get(key);

  let wins = false;
  for (let row = 0; row < counts.length && !wins; row += 1) {
    for (let take = 1; take <= counts[row]; take += 1) {
      if (total - take < 1) continue;
      const next = counts.slice();
      next[row] -= take;
      if (!canWin(next)) {
        wins = true;
        break;
      }
    }
  }
  winMemo.set(key, wins);
  return wins;
}

/**
 * @param {number[]} counts
 * @returns {{row:number, take:number}[]}
 */
function allLegalMoves(counts) {
  const total = countsTotal(counts);
  const moves = [];
  for (let row = 0; row < counts.length; row += 1) {
    for (let take = 1; take <= counts[row]; take += 1) {
      if (total - take < 1) continue;
      moves.push({ row, take });
    }
  }
  return moves;
}

/**
 * Ход бота. Возвращает конкретные шишки, которые нужно забрать.
 * @param {number[][]} rows
 * @param {{difficulty?: 'easy'|'normal'|'hard', rng?: () => number}} [options]
 * @returns {{row:number, indexes:number[]}|null}
 */
export function botChooseMove(rows, options = {}) {
  const difficulty = options.difficulty || 'normal';
  const rng = options.rng || Math.random;

  const counts = rows.map((line) => line.reduce((sum, cell) => sum + (cell ? 1 : 0), 0));
  const moves = allLegalMoves(counts);
  if (moves.length === 0) return null;

  const winning = moves.filter((move) => {
    const next = counts.slice();
    next[move.row] -= move.take;
    return !canWin(next);
  });

  const mistakeChance = difficulty === 'easy' ? 0.8 : difficulty === 'hard' ? 0 : 0.4;
  let chosen;
  if (winning.length > 0 && rng() >= mistakeChance) {
    chosen = winning[Math.floor(rng() * winning.length)];
  } else {
    chosen = moves[Math.floor(rng() * moves.length)];
  }

  const present = [];
  rows[chosen.row].forEach((cell, index) => {
    if (cell) present.push(index);
  });
  for (let i = present.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [present[i], present[j]] = [present[j], present[i]];
  }

  return {
    row: chosen.row,
    indexes: present.slice(0, chosen.take).sort((a, b) => a - b),
  };
}

/**
 * Случайный легальный ход — для тестов и «пьяного эльфа».
 * @param {number[][]} rows
 * @returns {{row:number, indexes:number[]}|null}
 */
export function randomMove(rows, rng = Math.random) {
  const options = [];
  const total = totalCones(rows);
  for (let row = 0; row < rows.length; row += 1) {
    const present = [];
    rows[row].forEach((cell, index) => {
      if (cell) present.push(index);
    });
    for (let take = 1; take <= present.length; take += 1) {
      if (total - take < 1) continue;
      options.push({ row, take, present });
    }
  }
  if (options.length === 0) return null;
  const choice = options[Math.floor(rng() * options.length)];
  const shuffled = choice.present.slice();
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return { row: choice.row, indexes: shuffled.slice(0, choice.take).sort((a, b) => a - b) };
}
