/**
 * Локальный эмулятор Telegram Serverless.
 * Тот же сервис, что и в tgcloud/lib/service.js, но с памятью вместо SQLite.
 * Нужен, чтобы гонять Serverless-ветку Mini App без бота и деплоя.
 */
import { createMemoryRepo } from './memory-repo.js';
import {
  cancelQuick,
  createRoom,
  getState,
  joinRoom,
  leave,
  move,
  quickMatch,
  rematch,
} from '../tgcloud/lib/service.js';

const repo = createMemoryRepo();

const ROUTES = {
  createRoom: (user) => createRoom(repo, user),
  joinRoom: (user, input) => joinRoom(repo, user, input.code),
  quickMatch: (user) => quickMatch(repo, user),
  cancelQuick: (user) => cancelQuick(repo, user),
  move: (user, input) => move(repo, user, input),
  rematch: (user, input) => rematch(repo, user, input.code),
  leaveRoom: (user) => leave(repo, user),
  getState: (user, input) => getState(repo, user, input),
  getConfig: async () => ({ botUsername: null, botAppName: 'cones', serverless: true }),
};

function readJson(request, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('too_large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('bad_json'));
      }
    });
    request.on('error', reject);
  });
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

function header(request, name) {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

export async function handleDevApi(request, response, pathname) {
  const name = pathname.slice('/api/'.length);
  const route = ROUTES[name];
  if (!route) {
    sendJson(response, 404, { code: 'not_found', message: 'Неизвестный endpoint.' });
    return;
  }

  const rawId = String(header(request, 'x-cones-dev-id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!rawId) {
    sendJson(response, 401, { code: 'unauthorized', message: 'Нет гостевого идентификатора.' });
    return;
  }

  let devName = 'Гость';
  try {
    devName = decodeURIComponent(String(header(request, 'x-cones-dev-name') || '')) || 'Гость';
  } catch {
    // оставим имя по умолчанию
  }
  devName = devName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 24) || 'Гость';

  let input;
  try {
    input = await readJson(request);
  } catch {
    sendJson(response, 400, { code: 'bad_request', message: 'Некорректный запрос.' });
    return;
  }

  const user = { id: `dev:${rawId}`, name: devName, photo: null };
  try {
    const result = await route(user, input && typeof input === 'object' ? input : {});
    sendJson(response, 200, result);
  } catch (error) {
    if (error && typeof error.code === 'string') {
      sendJson(response, 400, { code: error.code, message: error.message });
      return;
    }
    console.error('[dev-api]', error);
    sendJson(response, 500, { code: 'server_error', message: 'Ошибка локального сервера.' });
  }
}
