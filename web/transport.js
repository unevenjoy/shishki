/**
 * Транспорт Mini App.
 *
 * - На tgcloud.ai работает Telegram Serverless: запросы к endpoints + polling.
 * - На своём сервере — WebSocket (локальная разработка и VPS-вариант).
 * - ?transport=serverless включает Serverless локально через dev-эмулятор.
 */
import { detectTransport } from './transport-mode.js';

const params = new URLSearchParams(location.search);

export const TRANSPORT = detectTransport(location.hostname, location.search);
export const IS_STATIC = TRANSPORT === 'static';
export const IS_SERVERLESS = TRANSPORT === 'serverless';

function localDevId() {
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

function localDevName() {
  try {
    const fromUrl = params.get('name');
    if (fromUrl && fromUrl.trim()) localStorage.setItem('cones.devName', fromUrl.trim().slice(0, 24));
    return localStorage.getItem('cones.devName') || 'Гость';
  } catch {
    return params.get('name') || 'Гость';
  }
}

let devServerless = null;

/** Локальный эмулятор Serverless: тот же контракт, но через /api/* dev-сервера. */
export function installDevServerless() {
  if (!IS_SERVERLESS) return;
  // На tgcloud.ai работает настоящий Serverless из telegram-web-app.js.
  if (/(^|\.)tgcloud\.ai$/i.test(location.hostname)) return;

  devServerless = {
    call(endpoint, input, callback) {
      if (typeof input === 'function') {
        callback = input;
        input = {};
      }
      const headers = {
        'content-type': 'application/json',
        'x-cones-dev-id': localDevId(),
        'x-cones-dev-name': encodeURIComponent(localDevName()),
      };
      fetch(`/api/${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(input || {}),
      })
        .then(async (response) => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok) {
            const error = new Error(data.message || 'Ошибка сервера');
            error.type = 'ENDPOINT_ERROR';
            error.status = response.status;
            error.parameters = { code: data.code };
            throw error;
          }
          return data;
        })
        .then((result) => callback(null, result))
        .catch((error) => callback(error));
    },
  };
}

/** Вызов endpoint'а с таймаутом; промис вместо колбэка. */
export function serverlessCall(name, input) {
  return new Promise((resolve, reject) => {
    const serverless = devServerless || window.Telegram?.WebApp?.Serverless;
    if (!serverless || typeof serverless.call !== 'function') {
      reject(Object.assign(new Error('Serverless недоступен'), { type: 'UNAVAILABLE' }));
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(Object.assign(new Error('Сервер не ответил'), { type: 'TIMEOUT' }));
    }, 12_000);

    const done = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };

    try {
      serverless.call(name, input || {}, done);
    } catch (error) {
      done(error);
    }
  });
}
