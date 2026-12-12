import { applyMove, botChooseMove, createInitialState, totalCones, validateMove } from './game.js';
import { mountArt } from './art.js';
import { IS_REMOTE, IS_STATIC, installDevServerless, remoteCall } from './transport.js';

const tg = window.Telegram?.WebApp ?? null;
const $ = (selector, root = document) => root.querySelector(selector);

const dom = {
  screens: {
    home: $('#screen-home'),
    waiting: $('#screen-waiting'),
    game: $('#screen-game'),
  },
  back: $('#back'),
  net: $('#net'),
  netBanner: $('#net-banner'),
  toast: $('#toast'),
  board: $('#board'),
  hint: $('#hint'),
  hintCount: $('#hint-count'),
  commit: $('#commit'),
  turnToken: $('#turn-token'),
  players: [$('#player-0'), $('#player-1')],
  menu: $('.menu'),
  wait: {
    eyebrow: $('#wait-eyebrow'),
    title: $('#wait-title'),
    code: $('#wait-code'),
    hint: $('#wait-hint'),
    actions: $('#wait-actions'),
    anim: $('#wait-anim'),
    share: $('#share-btn'),
    copy: $('#copy-btn'),
    cancel: $('#cancel-wait'),
  },
  result: $('#result'),
  resultEyebrow: $('#result-eyebrow'),
  resultTitle: $('#result-title'),
  resultText: $('#result-text'),
  resultScore: $('#result-score'),
  resultArt: $('#result-art'),
  rematch: $('#rematch'),
  toHome: $('#to-home'),
  codeModal: $('#code-modal'),
  codeInput: $('#code-input'),
  codeOk: $('#code-ok'),
  codeCancel: $('#code-cancel'),
};

const store = {
  screen: 'home',
  ready: false,
  hadConnection: false,
  ws: null,
  reconnectTimer: null,
  reconnectDelay: 600,
  me: null,
  config: {
    botUsername: null,
    botAppName: null,
    publicUrl: null,
    devMode: true,
  },
  room: null,
  roomCode: null,
  queued: false,
  pending: false,
  local: null,
  sel: { row: -1, cols: new Set() },
  botTimer: null,
  toastTimer: null,
  moveTimer: null,
  shownMoveCount: -1,
  pendingStart: '',
};

const cells = [];

function initTelegram() {
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor('#070e0a');
    tg.setBackgroundColor('#070e0a');
    tg.disableVerticalSwipes?.();
    tg.BackButton?.onClick(() => handleBack());
  } catch {
    // Старые клиенты Telegram могут не знать часть методов.
  }
}

async function fetchConfig() {
  try {
    const response = await fetch('/api/config');
    if (!response.ok) return;
    const config = await response.json();
    store.config = { ...store.config, ...config };
  } catch {
    // Ничего страшного: настройки придут вместе с hello.
  }
}

/* ═══════════════════════════════════════════════════════════════
   Соединение
   ═══════════════════════════════════════════════════════════════ */

function bootStatic() {
  store.ready = true;
  store.config = { ...store.config, devMode: false };
  document.body.classList.add('is-static');
  applyStaticHome();
  setNet('online');
  showHome();
}

/** На GitHub Pages онлайн-кнопки не нужны: остаётся игра с эльфом. */
function applyStaticHome() {
  const botButton = document.querySelector('[data-action="bot"]');
  if (botButton) {
    botButton.classList.remove('btn-ghost');
    botButton.classList.add('btn-primary');
    botButton.textContent = 'Сыграть с эльфом';
  }
  const note = document.getElementById('static-note');
  if (note) note.hidden = false;
}

function bootRemote() {
  const telegramInitData = window.Telegram?.WebApp?.initData || '';
  const localDev = /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(location.hostname);

  // Открыли Pages в обычном браузере: онлайн всё равно требует initData,
  // поэтому показываем соло-режим и не дёргаем Worker зря.
  if (IS_REMOTE && !telegramInitData && !localDev) {
    document.body.classList.add('is-static');
    applyStaticHome();
    const note = document.getElementById('static-note');
    if (note) note.textContent = 'Онлайн-столы открываются в Telegram';
    store.ready = true;
    store.hadConnection = false;
    setNet('online');
    showHome();
    return;
  }

  store.ready = true;
  store.hadConnection = true;
  store.config = { ...store.config, devMode: false };
  setNet('online');

  remoteCall('getConfig', {})
    .then((config) => {
      if (config && typeof config === 'object') {
        store.config = { ...store.config, ...config };
      }
    })
    .catch(() => {
      // Не критично: ссылку-приглашение соберём из того, что знаем.
    });

  const startCode = readStartCode();
  if (startCode) {
    joinRoom(startCode);
  } else {
    restoreRemote();
  }
}

async function restoreRemote() {
  try {
    const result = await remoteCall('getState', {});
    handleRemoteResult({ t: 'getState' }, result);
  } catch (error) {
    handleRemoteError({ t: 'getState' }, error);
  }
}

function connect() {
  if (store.ws && store.ws.readyState <= WebSocket.OPEN) return;

  setNet('connecting');
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let socket;
  try {
    socket = new WebSocket(`${protocol}//${location.host}/ws`);
  } catch {
    scheduleReconnect();
    return;
  }
  store.ws = socket;

  socket.addEventListener('open', () => {
    store.reconnectDelay = 600;
    send({
      t: 'hello',
      initData: tg?.initData || '',
      devId: getDevId(),
      devName: getDevName(),
    });
  });

  socket.addEventListener('message', (event) => {
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    handleMessage(message);
  });

  socket.addEventListener('close', (event) => {
    if (store.ws === socket) store.ws = null;
    store.ready = false;
    setNet('offline');
    if (event.code === 4001) {
      toast('Игра открыта в другом окне');
      return;
    }
    if (event.code === 4003) {
      toast('Открой игру через Telegram — или сыграй с эльфом');
      return;
    }
    scheduleReconnect();
  });

  socket.addEventListener('error', () => {
    // close придёт следом и всё починит.
  });
}

function scheduleReconnect() {
  clearTimeout(store.reconnectTimer);
  store.reconnectTimer = setTimeout(() => {
    store.reconnectDelay = Math.min(5000, Math.round(store.reconnectDelay * 1.7));
    connect();
  }, store.reconnectDelay);
}

function send(payload) {
  if (IS_STATIC) return false;
  if (IS_REMOTE) return sendRemote(payload);
  if (!store.ws || store.ws.readyState !== WebSocket.OPEN) {
    toast('Связь с лесом потеряна…');
    return false;
  }
  store.ws.send(JSON.stringify(payload));
  return true;
}

const SERVERLESS_ENDPOINTS = {
  create: 'createRoom',
  join: 'joinRoom',
  quick: 'quickMatch',
  cancel_quick: 'cancelQuick',
  move: 'move',
  rematch: 'rematch',
  leave: 'leaveRoom',
};

function sendRemote(payload) {
  const endpoint = SERVERLESS_ENDPOINTS[payload.t];
  if (!endpoint) return false;

  const input = { ...payload };
  delete input.t;
  if (payload.t === 'move' || payload.t === 'rematch' || payload.t === 'leave') {
    input.code = store.roomCode || '';
  }

  remoteCall(endpoint, input)
    .then((result) => handleRemoteResult(payload, result))
    .catch((error) => handleRemoteError(payload, error));
  return true;
}

function handleRemoteResult(payload, result) {
  setNet('online');
  if (payload.t === 'move') {
    store.pending = false;
    clearTimeout(store.moveTimer);
  }
  if (payload.t === 'cancel_quick') store.queued = false;

  if (!result || typeof result !== 'object') return;

  if (result.queued) {
    store.queued = true;
    store.room = null;
    openWaiting();
    renderWaiting();
    return;
  }
  if (result.closed) {
    onRoomClosed(result.reason || 'left');
    return;
  }
  if (result.room) {
    onState(result.room);
    return;
  }
  if (result.gone && store.roomCode) {
    onRoomClosed('left');
  }
}

function handleRemoteError(payload, error) {
  if (payload.t === 'move') {
    store.pending = false;
    clearTimeout(store.moveTimer);
  }

  const code =
    error?.parameters?.code ||
    (error?.type === 'UNAUTHORIZED' ? 'unauthorized' : error?.type === 'TIMEOUT' ? 'timeout' : 'server_error');
  const message =
    code === 'unauthorized'
      ? 'Открой игру через Telegram'
      : error?.message || 'Связь с лесом потерялась.';

  if (code === 'stale') {
    toast(message);
    setNet('online');
    pollRemote();
    return;
  }
  if (code === 'timeout' || error?.type === 'UNAVAILABLE') {
    setNet('offline');
    toast('Связь задумалась — попробуй ещё раз');
    return;
  }
  if (code === 'unauthorized') {
    setNet('offline');
  }
  onError({ code, message });
}

/* ── Polling вместо WebSocket ─────────────────────────────────── */

let pollTimer = null;
let pollBusy = false;
let pollFailures = 0;

function startPolling() {
  if (!IS_REMOTE || pollTimer) return;
  pollTimer = setInterval(pollRemote, 1500);
}

function stopPolling() {
  clearInterval(pollTimer);
  pollTimer = null;
}

async function pollRemote() {
  if (!IS_REMOTE || pollBusy || document.hidden) return;
  if (store.local || (!store.room && !store.queued)) return;

  pollBusy = true;
  try {
    const code = store.roomCode || '';
    const result = await remoteCall('getState', code ? { code } : {});
    pollFailures = 0;
    setNet('online');
    if (!result || typeof result !== 'object') return;

    if (result.room) {
      const changed =
        !store.room ||
        result.room.revision !== store.room.revision ||
        result.room.status !== store.room.status;
      if (changed) onState(result.room);
      return;
    }
    if (result.queued) {
      if (!store.queued) {
        store.queued = true;
        store.room = null;
        openWaiting();
        renderWaiting();
      }
      return;
    }
    if (result.closed) {
      onRoomClosed(result.reason || 'left');
      return;
    }
    if (store.queued) {
      store.queued = false;
      toast('Поиск отменился — попробуй ещё раз');
      showHome();
      return;
    }
    if (store.room) onRoomClosed('left');
  } catch {
    pollFailures += 1;
    if (pollFailures >= 3) setNet('offline');
  } finally {
    pollBusy = false;
  }
}

function getDevId() {
  let id = null;
  try {
    id = localStorage.getItem('cones.devId');
  } catch {
    // приватный режим
  }
  if (!id) {
    id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    try {
      localStorage.setItem('cones.devId', id);
    } catch {
      // ignore
    }
  }
  return id;
}

function getDevName() {
  const telegramName = tg?.initDataUnsafe?.user?.first_name;
  if (telegramName) return telegramName;

  try {
    const fromUrl = new URLSearchParams(location.search).get('name');
    if (fromUrl && fromUrl.trim()) {
      const clean = fromUrl.trim().slice(0, 24);
      localStorage.setItem('cones.devName', clean);
      return clean;
    }
    const saved = localStorage.getItem('cones.devName');
    if (saved) return saved;
  } catch {
    // приватный режим — обойдёмся гостевым именем
  }

  const suffix = getDevId().replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase();
  return `Гость ${suffix}`;
}

function setNet(status) {
  dom.net.classList.remove('offline', 'connecting');
  if (status === 'offline') dom.net.classList.add('offline');
  if (status === 'connecting') dom.net.classList.add('connecting');
  dom.netBanner.hidden = !(status === 'offline' && store.hadConnection);
}

/* ═══════════════════════════════════════════════════════════════
   Сообщения сервера
   ═══════════════════════════════════════════════════════════════ */

function handleMessage(message) {
  switch (message.t) {
    case 'hello':
      onHello(message);
      break;
    case 'state':
      onState(message.room);
      break;
    case 'queued':
      store.queued = true;
      store.room = null;
      openWaiting();
      renderWaiting();
      break;
    case 'queue_canceled':
      store.queued = false;
      break;
    case 'room_closed':
      onRoomClosed(message.reason);
      break;
    case 'left':
      break;
    case 'error':
      onError(message);
      break;
    case 'pong':
      break;
    default:
      break;
  }
}

function onHello(message) {
  store.ready = true;
  store.hadConnection = true;
  store.me = message.user;
  store.config = {
    ...store.config,
    botUsername: message.botUsername || store.config.botUsername,
    botAppName: message.botAppName || store.config.botAppName,
    publicUrl: message.publicUrl || store.config.publicUrl,
    devMode: message.devMode,
  };
  setNet('online');

  if (store.local) return; // не выдёргиваем из одиночной партии

  const target = message.activeRoom || store.roomCode || store.pendingStart;
  store.pendingStart = '';
  if (target) {
    joinRoom(target);
  } else {
    showHome();
  }
}

function onState(room) {
  store.ready = true;
  store.pending = false;
  clearTimeout(store.moveTimer);
  store.queued = false;
  store.local = null;
  store.room = room;
  store.roomCode = room.code;
  try {
    sessionStorage.setItem('cones.room', room.code);
  } catch {
    // ignore
  }

  if (room.status === 'waiting') {
    openWaiting();
    renderWaiting();
    return;
  }

  if (room.moveCount !== undefined && room.moveCount !== store.shownMoveCount) {
    const last = room.lastMove;
    if (last && last.player !== room.you && store.shownMoveCount >= 0) {
      flashRow(last.row);
    }
    store.shownMoveCount = room.moveCount;
  }

  if (store.sel.row !== -1 && store.room.turn !== store.room.you) clearSelection();
  openGame();
  renderGame();
}

function onRoomClosed(reason) {
  clearRoomState();
  showHome();
  const messages = {
    left: 'Соперник вышел из-за стола',
    timeout: 'Соперник не вернулся — стол закрыт',
    expired: 'Стол простоял слишком долго и закрылся',
  };
  toast(messages[reason] || 'Стол закрыт');
}

function onError(message) {
  store.pending = false;
  clearTimeout(store.moveTimer);
  toast(message.message || 'Что-то пошло не так');
  if (['not_found', 'room_full', 'room_orphaned'].includes(message.code)) {
    clearRoomState();
    showHome();
  } else {
    const view = currentView();
    if (view) renderGame();
  }
}

/* ═══════════════════════════════════════════════════════════════
   Экраны и навигация
   ═══════════════════════════════════════════════════════════════ */

function setScreen(name) {
  store.screen = name;
  document.body.dataset.screen = name;
  for (const [key, element] of Object.entries(dom.screens)) {
    element.classList.toggle('is-active', key === name);
  }
  dom.back.hidden = name === 'home';
  try {
    if (name === 'home') tg?.BackButton?.hide();
    else tg?.BackButton?.show();
  } catch {
    // ignore
  }
}

function showHome() {
  stopPolling();
  store.room = null;
  store.queued = false;
  clearSelection();
  dom.result.hidden = true;
  setScreen('home');
  if (dom.screens.home) dom.screens.home.scrollTop = 0;
}

function openWaiting() {
  clearSelection();
  dom.result.hidden = true;
  setScreen('waiting');
  startPolling();
}

function openGame() {
  setScreen('game');
  startPolling();
}

function handleBack() {
  if (store.screen === 'waiting') {
    cancelWaiting();
    return;
  }
  if (store.screen === 'game') {
    requestLeave();
  }
}

async function requestLeave() {
  if (store.local) {
    clearLocal();
    showHome();
    return;
  }
  if (!store.room) {
    showHome();
    return;
  }
  if (store.room.status === 'finished') {
    leaveOnline();
    return;
  }
  const confirmed = await askConfirm('Выйти из-за стола? Партия пропадёт.');
  if (confirmed) leaveOnline();
}

function leaveOnline() {
  send({ t: 'leave' });
  clearRoomState();
  showHome();
}

function clearRoomState() {
  clearTimeout(store.moveTimer);
  store.room = null;
  store.roomCode = null;
  store.pending = false;
  store.queued = false;
  store.shownMoveCount = -1;
  try {
    sessionStorage.removeItem('cones.room');
  } catch {
    // ignore
  }
}

function clearLocal() {
  clearTimeout(store.botTimer);
  store.botTimer = null;
  store.local = null;
}

function askConfirm(message) {
  // Вне Telegram (локальная разработка) нативный showConfirm не отвечает.
  if (tg?.showConfirm && tg.initData) {
    return new Promise((resolve) => {
      tg.showConfirm(message, (confirmed) => resolve(Boolean(confirmed)));
    });
  }
  return Promise.resolve(window.confirm(message));
}

/* ═══════════════════════════════════════════════════════════════
   Поле
   ═══════════════════════════════════════════════════════════════ */

function buildBoard() {
  for (let row = 0; row < 5; row += 1) {
    const rowElement = document.createElement('div');
    rowElement.className = 'cone-row';
    rowElement.dataset.row = String(row);

    for (let col = 0; col < 5; col += 1) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'cone';
      button.dataset.row = String(row);
      button.dataset.col = String(col);
      button.setAttribute('aria-label', `Ряд ${row + 1}, шишка ${col + 1}`);
      button.style.setProperty('--tilt', `${(((row * 7 + col * 13) % 9) - 4) * 0.9}deg`);
      button.innerHTML =
        '<svg viewBox="0 0 48 64" aria-hidden="true"><use href="#cone-sym" x="0" y="0" width="48" height="64"/></svg>';
      button.addEventListener('click', () => onConeClick(row, col));
      rowElement.appendChild(button);
      cells.push({ button, row, col });
    }

    dom.board.appendChild(rowElement);
  }

  dom.wait.anim.innerHTML =
    '<svg viewBox="0 0 48 64" aria-hidden="true"><use href="#cone-sym" x="0" y="0" width="48" height="64"/></svg>'.repeat(3);
  dom.resultArt.innerHTML =
    '<svg viewBox="0 0 48 64" aria-hidden="true"><use href="#cone-sym" x="0" y="0" width="48" height="64"/></svg>';
}

function currentView() {
  if (store.local) return store.local;
  if (store.room) return { ...store.room, mode: 'online' };
  return null;
}

function canPlay(view) {
  if (!view || view.status !== 'playing' || store.pending) return false;
  if (view.mode === 'online') {
    if (view.you < 0 || view.you !== view.turn) return false;
    const [first, second] = view.players;
    return Boolean(first && second && first.connected && second.connected);
  }
  if (view.mode === 'bot') return view.turn === 0;
  return true;
}

function onConeClick(row, col) {
  const view = currentView();
  if (!canPlay(view)) return;
  if (!view.rows[row][col]) return;

  const total = totalCones(view.rows);
  const sameRow = store.sel.row === row;
  const isSelected = sameRow && store.sel.cols.has(col);
  const selectedCount = sameRow ? store.sel.cols.size : 0;

  if (!isSelected && selectedCount + 1 > total - 1) {
    haptic('error');
    toast('Последнюю шишку брать нельзя');
    return;
  }

  if (!sameRow) {
    store.sel.row = row;
    store.sel.cols.clear();
  }
  if (isSelected) store.sel.cols.delete(col);
  else store.sel.cols.add(col);

  if (store.sel.cols.size === 0) store.sel.row = -1;

  haptic('selection');
  paintBoard(view);
  updateHint(view);
  updateActionBar(view);
}

function clearSelection() {
  store.sel.row = -1;
  store.sel.cols.clear();
}

function paintBoard(view) {
  const interactive = canPlay(view);
  dom.board.classList.toggle('locked', !interactive);

  for (const cell of cells) {
    const present = view.rows[cell.row][cell.col] === 1;
    const selected =
      present && store.sel.row === cell.row && store.sel.cols.has(cell.col);
    cell.button.classList.toggle('gone', !present);
    cell.button.classList.toggle('sel', selected);
    cell.button.disabled = !interactive;
  }
}

function flashRow(row) {
  const element = dom.board.children[row];
  if (!element) return;
  element.classList.remove('flash');
  void element.offsetWidth;
  element.classList.add('flash');
  setTimeout(() => element.classList.remove('flash'), 900);
}

/* ═══════════════════════════════════════════════════════════════
   Ходы
   ═══════════════════════════════════════════════════════════════ */

function commitMove() {
  const view = currentView();
  if (!canPlay(view)) return;
  const count = store.sel.cols.size;
  if (count === 0) return;

  const row = store.sel.row;
  const indexes = [...store.sel.cols].sort((a, b) => a - b);

  if (view.mode === 'online') {
    store.pending = true;
    if (!send({ t: 'move', row, indexes })) {
      store.pending = false;
      return;
    }
    clearSelection();
    paintBoard(view);
    updateActionBar(view);
    armMoveTimeout();
    haptic('medium');
    return;
  }

  applyLocalMove(row, indexes);
}

function armMoveTimeout() {
  if (IS_REMOTE) return;
  clearTimeout(store.moveTimer);
  store.moveTimer = setTimeout(() => {
    if (!store.pending) return;
    store.pending = false;
    toast('Связь задумалась — переподключаемся');
    try {
      store.ws?.close();
    } catch {
      // ignore
    }
  }, 10_000);
}

function applyLocalMove(row, indexes) {
  const local = store.local;
  if (!local || local.status !== 'playing') return;

  const check = validateMove(local, row, indexes);
  if (!check.ok) {
    toast('Так ходить нельзя');
    return;
  }

  const next = applyMove(local, row, check.indexes);
  local.rows = next.rows;
  local.turn = next.turn;
  local.status = next.status;
  local.winner = next.winner;
  local.taken = next.taken;
  if (next.status === 'finished') {
    local.wins[next.winner] += 1;
  }
  local.lastMove = next.lastMove;
  local.moveCount = next.moveCount;

  clearSelection();
  renderGame();

  if (next.status === 'finished') {
    if (local.mode === 'hotseat' || local.winner === 0) haptic('success');
    else haptic('error');
  } else if (local.mode === 'bot' && local.turn === 1) {
    scheduleBotMove();
  }
}

function scheduleBotMove() {
  clearTimeout(store.botTimer);
  store.botTimer = setTimeout(() => {
    const local = store.local;
    if (!local || local.mode !== 'bot' || local.status !== 'playing' || local.turn !== 1) return;
    const move = botChooseMove(local.rows, { difficulty: 'normal' });
    if (!move) return;
    applyLocalMove(move.row, move.indexes);
  }, 650 + Math.random() * 550);
}

function startLocal(mode) {
  if (store.roomCode) send({ t: 'leave' });
  stopPolling();
  clearRoomState();
  clearLocal();
  const elfStarts = mode === 'bot' && Math.random() < 0.5;
  store.local = {
    mode,
    players:
      mode === 'bot'
        ? [{ name: 'Ты', photo: null, connected: true }, { name: 'Эльф', photo: null, connected: true }]
        : [{ name: 'Эльф 1', photo: null, connected: true }, { name: 'Эльф 2', photo: null, connected: true }],
    you: 0,
    rows: createInitialState().rows,
    turn: elfStarts ? 1 : 0,
    status: 'playing',
    winner: null,
    taken: [0, 0],
    wins: [0, 0],
    lastMove: null,
    moveCount: 0,
    rematch: [false, false],
  };
  store.shownMoveCount = -1;
  clearSelection();
  dom.result.hidden = true;
  openGame();
  renderGame();
  if (mode === 'bot') {
    announceStart(elfStarts);
    if (elfStarts) scheduleBotMove();
  }
}

/** Реванш в одиночной игре: счёт серии сохраняется, первый ход разыгрывается заново. */
function resetLocalGame() {
  const local = store.local;
  if (!local) return;

  const fresh = createInitialState(0);
  const elfStarts = local.mode === 'bot' && Math.random() < 0.5;
  local.rows = fresh.rows;
  local.turn = elfStarts ? 1 : 0;
  local.status = 'playing';
  local.winner = null;
  local.taken = [0, 0];
  local.lastMove = null;
  local.moveCount = 0;
  local.rematch = [false, false];
  store.shownMoveCount = -1;
  clearSelection();
  dom.result.hidden = true;
  openGame();
  renderGame();

  if (local.mode === 'bot') {
    announceStart(elfStarts);
    if (elfStarts) scheduleBotMove();
  }
}

function announceStart(elfStarts) {
  toast(elfStarts ? 'Первым ходит эльф' : 'Ты ходишь первым');
}

/* ═══════════════════════════════════════════════════════════════
   Отрисовка
   ═══════════════════════════════════════════════════════════════ */

function renderGame() {
  const view = currentView();
  if (!view) return;

  renderPlayers(view);
  paintBoard(view);
  updateHint(view);
  updateActionBar(view);
  renderResult(view);
}

function renderPlayers(view) {
  dom.turnToken.classList.toggle(
    'live',
    view.status === 'playing' && view.players[0]?.connected && view.players[1]?.connected,
  );

  view.players.forEach((player, index) => {
    const card = dom.players[index];
    if (!card) return;
    const avatar = $('[data-avatar]', card);
    const nameElement = $('[data-name]', card);
    const scoreElement = $('[data-score]', card);
    const scoreLabel = $('[data-score-label]', card);

    card.classList.toggle('active', view.status === 'playing' && view.turn === index);
    card.classList.toggle('is-you', view.mode === 'online' && view.you === index);
    card.classList.toggle('winner', view.status === 'finished' && view.winner === index);
    card.classList.toggle('offline', Boolean(player && player.connected === false));

    const name = player?.name || 'Ждём…';
    nameElement.textContent = name;
    const wins = view.wins?.[index] ?? 0;
    scoreElement.textContent = String(wins);
    scoreLabel.textContent = plural(wins, 'победа', 'победы', 'побед');

    const letter = (name.trim()[0] || '?').toUpperCase();
    const photo = player?.photo || '';
    const badge = player ? letter : '·';

    if (avatar.dataset.photo !== photo || avatar.dataset.badge !== badge) {
      avatar.dataset.photo = photo;
      avatar.dataset.badge = badge;
      avatar.innerHTML = '';
      if (photo) {
        const image = document.createElement('img');
        image.alt = '';
        image.src = photo;
        image.addEventListener('error', () => {
          image.remove();
          avatar.dataset.photo = 'error';
          avatar.textContent = badge;
        });
        avatar.appendChild(image);
      } else {
        avatar.textContent = badge;
      }
    }
  });
}

function updateHint(view) {
  let text = '';
  let muted = false;

  if (view.status === 'finished') {
    text = 'Партия окончена';
    muted = true;
  } else if (view.mode === 'online') {
    const opponent = view.players[view.you === 0 ? 1 : 0];
    if (!opponent) {
      text = 'Ждём соперника…';
      muted = true;
    } else if (view.players.some((player) => player && player.connected === false)) {
      text = 'Соперник потерял связь…';
      muted = true;
    } else if (view.turn === view.you) {
      text = 'Твой ход';
    } else {
      text = `Ход: ${opponent.name}`;
      muted = true;
    }
  } else if (view.mode === 'bot') {
    text = view.turn === 0 ? 'Твой ход' : 'Эльф думает…';
    muted = view.turn !== 0;
  } else {
    text = `Ход: ${view.players[view.turn]?.name || '…'}`;
  }

  dom.hint.textContent = text;
  dom.hint.classList.toggle('is-muted', muted);

  const count = store.sel.cols.size;
  dom.hintCount.textContent = count > 0 ? `выбрано ${count}` : '';
}

function updateActionBar(view) {
  const count = store.sel.cols.size;
  const active = canPlay(view);
  let label = 'Выбери шишки';

  if (view.status !== 'playing') {
    label = 'Партия окончена';
  } else if (!active) {
    if (view.mode === 'online' && view.players.some((player) => player && player.connected === false)) {
      label = 'Соперник потерял связь';
    } else if (view.mode === 'bot') {
      label = 'Эльф думает…';
    } else {
      label = 'Не твой ход';
    }
  } else if (count > 0) {
    label = `Взять ${count} ${plural(count, 'шишку', 'шишки', 'шишек')}`;
  }

  dom.commit.textContent = store.pending ? 'Ходим…' : label;
  dom.commit.disabled = !(active && count > 0) || store.pending;
}

function renderResult(view) {
  if (view.status !== 'finished') {
    dom.result.hidden = true;
    return;
  }

  const isHotseat = view.mode === 'hotseat';
  const isWin = !isHotseat && view.winner === view.you;
  const winnerName = view.players[view.winner]?.name || '…';

  dom.result.hidden = false;
  dom.resultEyebrow.textContent = 'партия окончена';
  dom.resultTitle.textContent = isHotseat ? `Победа: ${winnerName}` : isWin ? 'Победа!' : 'Поражение';
  const loserName = view.players[1 - view.winner]?.name || 'Проигравший';
  dom.resultText.textContent = isHotseat
    ? `${loserName} идёт за дровами.`
    : isWin
      ? 'Проигравший идёт за дровами.'
      : 'Что ж, придётся идти за дровами.';

  const you = view.you >= 0 ? view.you : 0;
  const other = 1 - you;
  const wins = view.wins || [0, 0];
  dom.resultScore.textContent = isHotseat
    ? `Серия: ${wins[0]} — ${wins[1]}`
    : `Побед в серии: ${wins[you]} — ${wins[other]}`;

  if (view.mode === 'online') {
    const waiting = Boolean(view.rematch?.[you]);
    dom.rematch.textContent = waiting ? 'Ждём соперника…' : 'Ещё раз';
    dom.rematch.disabled = waiting;
  } else {
    dom.rematch.textContent = 'Ещё раз';
    dom.rematch.disabled = false;
  }

  dom.resultArt.classList.toggle('lose', !isHotseat && !isWin);
}

function renderWaiting() {
  const hasRoom = Boolean(store.room && store.room.status === 'waiting');

  dom.wait.title.textContent = hasRoom ? 'Ждём соперника' : 'Ищем соперника';
  dom.wait.eyebrow.textContent = hasRoom ? 'стол накрыт' : 'поиск за столом';
  dom.wait.code.textContent = hasRoom ? store.room.code : '····';
  dom.wait.code.classList.toggle('is-dots', !hasRoom);
  dom.wait.hint.textContent = hasRoom
    ? 'Отправь другу ссылку — он сядет напротив.'
    : 'Как только кто-то освободится — сядем за стол.';
  dom.wait.actions.hidden = !hasRoom;
  dom.wait.cancel.textContent = hasRoom ? 'Отменить' : 'Отменить поиск';
}

/* ═══════════════════════════════════════════════════════════════
   Действия
   ═══════════════════════════════════════════════════════════════ */

function ensureReady() {
  if (!store.ready) {
    toast('Ещё подключаемся к лесу…');
    return false;
  }
  return true;
}

function createRoom() {
  if (!ensureReady()) return;
  clearLocal();
  if (!send({ t: 'create' })) return;
  haptic('medium');
}

function quickMatch() {
  if (!ensureReady()) return;
  clearLocal();
  if (!send({ t: 'quick' })) return;
  haptic('medium');
}

function joinRoom(code) {
  const normalized = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!normalized) return;
  if (!ensureReady()) return;
  store.roomCode = normalized;
  try {
    sessionStorage.setItem('cones.room', normalized);
  } catch {
    // ignore
  }
  send({ t: 'join', code: normalized });
}

function cancelWaiting() {
  if (store.queued) {
    send({ t: 'cancel_quick' });
    store.queued = false;
  } else if (store.room) {
    send({ t: 'leave' });
  }
  clearRoomState();
  showHome();
}

function inviteLink(code) {
  const { botUsername, botAppName, publicUrl } = store.config;
  if (botUsername && botAppName) {
    return `https://t.me/${botUsername}/${botAppName}?startapp=${encodeURIComponent(`room_${code}`)}`;
  }
  if (botUsername) {
    // Без имени приложения ведём через сообщение бота: он пришлёт кнопку.
    return `https://t.me/${botUsername}?start=${encodeURIComponent(`room_${code}`)}`;
  }
  const base = (publicUrl || location.origin).replace(/\/+$/, '');
  return `${base}/?room=${encodeURIComponent(code)}`;
}

async function shareInvite() {
  const code = store.room?.code;
  if (!code) return;
  const link = inviteLink(code);
  const text = `Сыграем в «Шишки»? Стол ${code}. Последняя шишка — проигрыш.`;

  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;

  // Внутри Telegram — нативный выбор чата через WebApp API.
  if (tg?.initData && link.includes('t.me/')) {
    try {
      tg.openTelegramLink(shareUrl);
      return;
    } catch {
      // ниже попробуем системный share
    }
  }

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Шишки', text, url: link });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }

  if (tg && link.includes('t.me/')) {
    try {
      tg.openTelegramLink(shareUrl);
      return;
    } catch {
      // ниже скопируем
    }
  }

  copyText(link, 'Ссылка скопирована');
}

async function copyText(text, message) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    // Fallback для старых webview.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
  }
  toast(copied ? message : text);
  if (copied) haptic('success');
}

/* ═══════════════════════════════════════════════════════════════
   События интерфейса
   ═══════════════════════════════════════════════════════════════ */

function bindUI() {
  dom.menu.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const action = button.dataset.action;
    if (action === 'friend') createRoom();
    if (action === 'quick') quickMatch();
    if (action === 'code') openCodeModal();
    if (action === 'bot') startLocal('bot');
    if (action === 'hotseat') startLocal('hotseat');
  });

  dom.back.addEventListener('click', handleBack);
  dom.commit.addEventListener('click', commitMove);
  dom.wait.share.addEventListener('click', shareInvite);
  dom.wait.copy.addEventListener('click', () => {
    if (store.room?.code) copyText(store.room.code, 'Код скопирован');
  });
  dom.wait.cancel.addEventListener('click', cancelWaiting);

  dom.rematch.addEventListener('click', onRematch);
  dom.toHome.addEventListener('click', () => {
    if (store.local) {
      clearLocal();
      showHome();
    } else {
      leaveOnline();
    }
  });

  dom.codeOk.addEventListener('click', submitCode);
  dom.codeCancel.addEventListener('click', closeCodeModal);
  dom.codeModal.addEventListener('click', (event) => {
    if (event.target === dom.codeModal) closeCodeModal();
  });
  dom.codeInput.addEventListener('input', () => {
    dom.codeInput.value = dom.codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  });
  dom.codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') submitCode();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (IS_STATIC) return;
    if (IS_REMOTE) {
      if (store.screen !== 'home') {
        startPolling();
        pollRemote();
      }
      return;
    }
    if (!store.ws) connect();
  });

}

function onRematch() {
  const view = currentView();
  if (!view || view.status !== 'finished') return;
  if (view.mode === 'online') {
    const you = store.room?.you ?? 0;
    if (store.room?.rematch?.[you]) return;
    if (!send({ t: 'rematch' })) return;
    dom.rematch.disabled = true;
    dom.rematch.textContent = 'Ждём соперника…';
    return;
  }
  resetLocalGame();
}

function openCodeModal() {
  if (!ensureReady()) return;
  dom.codeInput.value = '';
  dom.codeModal.hidden = false;
  setTimeout(() => dom.codeInput.focus(), 60);
}

function closeCodeModal() {
  dom.codeModal.hidden = true;
  dom.codeInput.blur();
}

function submitCode() {
  const code = dom.codeInput.value.trim().toUpperCase();
  if (code.length < 4) {
    toast('Код — четыре буквы');
    return;
  }
  closeCodeModal();
  joinRoom(code);
}

/* ═══════════════════════════════════════════════════════════════
   Мелочи
   ═══════════════════════════════════════════════════════════════ */

function plural(count, one, few, many) {
  const value = Math.abs(count) % 100;
  const last = value % 10;
  if (value > 10 && value < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function toast(message) {
  dom.toast.textContent = message;
  dom.toast.classList.add('show');
  clearTimeout(store.toastTimer);
  store.toastTimer = setTimeout(() => dom.toast.classList.remove('show'), 2600);
}

function haptic(type) {
  if (!tg?.HapticFeedback) return;
  try {
    if (type === 'error') tg.HapticFeedback.notificationOccurred('error');
    else if (type === 'success') tg.HapticFeedback.notificationOccurred('success');
    else if (type === 'selection') tg.HapticFeedback.selectionChanged();
    else tg.HapticFeedback.impactOccurred(type === 'medium' ? 'medium' : 'light');
  } catch {
    // ignore
  }
}

/* ── Стартовые параметры ─────────────────────────────────────── */

function readStartCode() {
  const params = new URLSearchParams(location.search);
  const raw =
    tg?.initDataUnsafe?.start_param ||
    params.get('startapp') ||
    params.get('room') ||
    '';
  if (!raw) return '';
  const match = String(raw).match(/room[_-]?([A-Z0-9]{3,8})/i);
  if (match) return match[1].toUpperCase();
  if (/^[A-Z0-9]{4,8}$/i.test(String(raw))) return String(raw).toUpperCase();
  return '';
}

/* ═══════════════════════════════════════════════════════════════
   Запуск
   ═══════════════════════════════════════════════════════════════ */

mountArt();
buildBoard();
bindUI();
initTelegram();
installDevServerless();

if (IS_STATIC) {
  bootStatic();
} else if (IS_REMOTE) {
  bootRemote();
} else {
  fetchConfig();
  store.pendingStart = readStartCode();
  if (!store.pendingStart) {
    try {
      store.roomCode = sessionStorage.getItem('cones.room') || null;
    } catch {
      // ignore
    }
  }
  connect();
}
