import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { loadEnvFile, readConfig } from './config.js';
import { handleDevApi } from './dev-api.js';
import { Hub } from './rooms.js';
import { botApi, cleanName, makeUserFromTelegram, validateInitData } from './telegram.js';

const WEB_ROOT = path.join(import.meta.dirname, '..', 'web');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const ERROR_MESSAGES = {
  unauthorized: 'Не удалось подтвердить вход через Telegram. Открой игру из бота.',
  not_found: 'Такого стола нет. Проверь код.',
  room_full: 'За этим столом уже играют двое.',
  room_orphaned: 'Хозяин стола потерял связь. Попробуй зайти чуть позже.',
  not_your_turn: 'Сейчас не твой ход.',
  game_over: 'Игра уже закончена.',
  not_playing: 'Соперник ещё не сел за стол.',
  opponent_offline: 'Соперник потерял связь — ждём его возвращения.',
  last_cone: 'Последнюю шишку брать нельзя.',
  not_finished: 'Игра ещё идёт.',
  busy: 'Слишком много столов. Попробуй позже.',
  no_room: 'Ты сейчас не за столом.',
  empty_move: 'Выбери хотя бы одну шишку.',
  bad_row: 'Такого ряда нет.',
  bad_index: 'Такой шишки нет.',
  duplicate_index: 'Шишка выбрана дважды.',
  cone_already_taken: 'Эту шишку уже забрали.',
  bad_request: 'Непонятный запрос.',
  rate_limited: 'Слишком часто. Переведи дыхание.',
  server_error: 'Что-то сломалось в лесу. Попробуй ещё раз.',
};

function errorPayload(code) {
  return { t: 'error', code, message: ERROR_MESSAGES[code] || 'Что-то пошло не так.' };
}

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  response.end(body);
}

async function resolveStatic(requestPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(requestPath);
  } catch {
    return null;
  }
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const target = path.resolve(WEB_ROOT, `.${pathname}`);
  const relative = path.relative(WEB_ROOT, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) return null;

  try {
    const stat = await fs.stat(target);
    if (stat.isDirectory()) return resolveStatic(path.posix.join(pathname, 'index.html'));
    return { file: target, size: stat.size };
  } catch {
    return null;
  }
}

/**
 * Собирает HTTP + WebSocket приложение. Возвращает всё нужное для тестов.
 * @param {object} [configOverrides]
 */
export function createApp(configOverrides = {}) {
  const config = { ...readConfig(), ...configOverrides };
  const hub = new Hub({
    reconnectMs: config.reconnectMs,
    roomTtlMs: config.roomTtlMs,
  });

  /** @type {Set<{ws:import('ws').WebSocket, user:null|object, alive:boolean}>} */
  const connections = new Set();
  const byUserId = new Map();
  let heartbeat = null;

  const server = http.createServer(async (request, response) => {
    const url = new URL(request.url || '/', 'http://localhost');

    if (url.pathname === '/healthz') {
      sendJson(response, 200, { ok: true, rooms: hub.rooms.size, queue: hub.queue.length });
      return;
    }

    if (url.pathname === '/api/config') {
      sendJson(response, 200, {
        botUsername: config.botUsername || null,
        botAppName: config.botAppName || null,
        devMode: Boolean(config.devMode),
        publicUrl: config.publicUrl || null,
      });
      return;
    }

    // Локальный эмулятор Telegram Serverless (только в гостевом режиме).
    if (url.pathname.startsWith('/api/')) {
      if (config.devMode && request.method === 'POST') {
        await handleDevApi(request, response, url.pathname);
      } else {
        sendJson(response, 404, { error: 'not_found' });
      }
      return;
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      sendJson(response, 405, { error: 'method_not_allowed' });
      return;
    }

    let resolved = await resolveStatic(url.pathname);
    // SPA-фолбэк: /room/ABCD и прочие пути отдают приложение.
    if (!resolved && !path.extname(url.pathname)) resolved = await resolveStatic('/index.html');

    if (!resolved) {
      sendJson(response, 404, { error: 'not_found' });
      return;
    }

    const ext = path.extname(resolved.file).toLowerCase();
    const headers = {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': resolved.size,
      'cache-control': ext === '.html' ? 'no-store' : 'no-cache',
      'x-content-type-options': 'nosniff',
    };
    response.writeHead(200, headers);
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    try {
      const data = await fs.readFile(resolved.file);
      response.end(data);
    } catch {
      response.destroy();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    let pathname = '/';
    try {
      pathname = new URL(request.url || '/', 'http://localhost').pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    const conn = {
      ws,
      user: null,
      alive: true,
      takeover: false,
      count: 0,
      windowStart: Date.now(),
      helloTimer: null,
      isOpen: () => ws.readyState === ws.OPEN,
    };
    connections.add(conn);

    const send = (payload) => {
      if (ws.readyState !== ws.OPEN) return;
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // закрытый сокет — не страшно
      }
    };

    conn.helloTimer = setTimeout(() => {
      if (!conn.user) ws.close(4008, 'hello timeout');
    }, 12_000);
    conn.helloTimer.unref?.();

    const fail = (code) => send(errorPayload(code));

    const requireUser = () => {
      if (!conn.user) {
        fail('unauthorized');
        return null;
      }
      return conn.user;
    };

    const rateOk = () => {
      const now = Date.now();
      if (now - conn.windowStart > 10_000) {
        conn.windowStart = now;
        conn.count = 0;
      }
      conn.count += 1;
      return conn.count <= 80;
    };

    function handleHello(message) {
      if (conn.user) return;

      let user = null;
      let telegramUser = null;

      if (config.botToken && typeof message.initData === 'string' && message.initData) {
        const check = validateInitData(message.initData, config.botToken);
        if (check.ok) {
          telegramUser = check.user;
          user = makeUserFromTelegram(check.user);
        }
      }

      if (!user && config.devMode) {
        const rawId = typeof message.devId === 'string' ? message.devId : '';
        const devId = rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || randomUUID();
        user = {
          id: `dev:${devId}`,
          name: cleanName(message.devName, telegramUser ? 'Игрок' : 'Гость'),
          photo: null,
          isTelegram: false,
        };
      }

      if (!user) {
        fail('unauthorized');
        ws.close(4003, 'unauthorized');
        return;
      }

      clearTimeout(conn.helloTimer);
      conn.helloTimer = null;
      conn.user = user;

      const previous = byUserId.get(user.id);
      if (previous && previous !== conn) {
        previous.takeover = true;
        try {
          previous.ws.close(4001, 'session moved');
        } catch {
          // ignore
        }
        connections.delete(previous);
      }
      byUserId.set(user.id, conn);

      send({
        t: 'hello',
        user,
        botUsername: config.botUsername || null,
        botAppName: config.botAppName || null,
        publicUrl: config.publicUrl || null,
        devMode: Boolean(config.devMode),
        activeRoom: hub.activeRoom(user.id),
      });
    }

    function handleMessage(raw) {
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        fail('bad_request');
        return;
      }
      if (!message || typeof message !== 'object') {
        fail('bad_request');
        return;
      }

      if (message.t === 'hello') {
        handleHello(message);
        return;
      }

      const user = requireUser();
      if (!user) return;

      const identity = { ...user, send };

      switch (message.t) {
        case 'create': {
          const result = hub.createRoom(identity);
          if (!result.ok) fail(result.error);
          break;
        }
        case 'join': {
          const result = hub.join(message.code, identity);
          if (!result.ok) fail(result.error);
          break;
        }
        case 'quick': {
          const result = hub.quick(identity);
          if (!result.ok) fail(result.error);
          break;
        }
        case 'cancel_quick': {
          hub.cancelQuick(user.id);
          send({ t: 'queue_canceled' });
          break;
        }
        case 'move': {
          const result = hub.move(user.id, message.row, message.indexes);
          if (!result.ok) fail(result.error);
          break;
        }
        case 'rematch': {
          const result = hub.rematch(user.id);
          if (!result.ok) fail(result.error);
          break;
        }
        case 'leave': {
          hub.leave(user.id);
          send({ t: 'left' });
          break;
        }
        case 'ping': {
          send({ t: 'pong' });
          break;
        }
        default: {
          fail('bad_request');
        }
      }
    }

    ws.on('pong', () => {
      conn.alive = true;
    });

    ws.on('message', (raw) => {
      conn.alive = true;
      if (!rateOk()) {
        fail('rate_limited');
        ws.close(4009, 'rate limited');
        return;
      }
      try {
        handleMessage(raw.toString());
      } catch (error) {
        console.error('[ws] handler error:', error);
        fail('server_error');
      }
    });

    ws.on('close', () => {
      clearTimeout(conn.helloTimer);
      connections.delete(conn);
      if (byUserId.get(conn.user?.id) === conn) byUserId.delete(conn.user.id);
      if (conn.user && !conn.takeover) hub.disconnect(conn.user.id);
    });

    ws.on('error', (error) => {
      console.error('[ws] socket error:', error.message);
    });
  });

  heartbeat = setInterval(() => {
    for (const conn of connections) {
      if (conn.alive === false) {
        conn.ws.terminate();
        continue;
      }
      conn.alive = false;
      try {
        conn.ws.ping();
      } catch {
        // ignore
      }
    }
  }, 25_000);
  heartbeat.unref?.();

  server.on('close', () => {
    clearInterval(heartbeat);
    hub.dispose();
    for (const conn of connections) {
      try {
        conn.ws.terminate();
      } catch {
        // ignore
      }
    }
    connections.clear();
  });

  return { server, wss, hub, config };
}

async function start() {
  loadEnvFile();
  const config = readConfig();
  const { server, config: resolved } = createApp(config);

  if (resolved.botToken && !resolved.botUsername) {
    try {
      const me = await botApi(resolved.botToken, 'getMe');
      resolved.botUsername = me.username;
      console.log(`[bot] @${me.username}`);
    } catch (error) {
      console.warn('[bot] не удалось получить имя бота:', error.message);
    }
  }

  server.listen(resolved.port, resolved.host, () => {
    const shownHost = resolved.host === '0.0.0.0' ? 'localhost' : resolved.host;
    console.log('');
    console.log('  🌲 Шишки — Telegram Mini App');
    console.log(`  http://${shownHost}:${resolved.port}`);
    console.log(`  режим: ${resolved.devMode ? 'гостевой (без Telegram)' : 'Telegram'}`);
    console.log(
      `  бот:   ${resolved.botUsername ? `@${resolved.botUsername}` : 'не настроен'}${resolved.botAppName ? ` / ${resolved.botAppName}` : ''}`,
    );
    console.log('');
  });

  const shutdown = () => {
    console.log('\nЗакрываем стол…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
