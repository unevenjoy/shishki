/**
 * Транспорт Mini App.
 *
 * - tgcloud.ai — Telegram Serverless (Serverless.call + polling).
 * - GitHub Pages + Worker — Cloudflare API (fetch + polling).
 * - Свой сервер — WebSocket.
 * - GitHub Pages без API — статика, только эльф.
 */
import { CLOUDFLARE_API_URL as CONFIG_CLOUDFLARE_URL } from './config.js';
import { detectTransport } from './transport-mode.js';

const params = new URLSearchParams(location.search);
const queryApi = (params.get('api') || '').trim();

export const CLOUDFLARE_API_URL = (queryApi || CONFIG_CLOUDFLARE_URL || '').replace(/\/+$/, '');

const detected = detectTransport(location.hostname, location.search, {
  cloudflareUrl: CLOUDFLARE_API_URL,
});

export const TRANSPORT =
  detected === 'cloudflare' && !CLOUDFLARE_API_URL
    ? /(^|\.)github\.io$/i.test(location.hostname)
      ? 'static'
      : 'ws'
    : detected;

export const IS_STATIC = TRANSPORT === 'static';
export const IS_SERVERLESS = TRANSPORT === 'serverless';
export const IS_CLOUDFLARE = TRANSPORT === 'cloudflare';
export const IS_REMOTE = IS_SERVERLESS || IS_CLOUDFLARE;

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

/** Вызов временного API на Cloudflare Workers. */
async function cloudflareCall(name, input) {
  if (!CLOUDFLARE_API_URL) {
    throw Object.assign(new Error('Игровой API не настроен'), { type: 'UNAVAILABLE' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  const headers = { 'content-type': 'application/json' };
  const initData = window.Telegram?.WebApp?.initData || '';

  if (initData) {
    headers['x-telegram-init-data'] = encodeURIComponent(initData);
  } else {
    // Локальная разработка: Worker принимает это только при DEV_MODE=1.
    headers['x-cones-dev-id'] = localDevId();
    headers['x-cones-dev-name'] = encodeURIComponent(localDevName());
  }

  try {
    const response = await fetch(`${CLOUDFLARE_API_URL}/api/${name}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(input || {}),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.message || 'Ошибка сервера');
      error.type = 'ENDPOINT_ERROR';
      error.status = response.status;
      error.parameters = { code: data.code };
      throw error;
    }
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw Object.assign(new Error('Сервер не ответил'), { type: 'TIMEOUT' });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Единая точка вызова: Cloudflare или Telegram Serverless. */
export function remoteCall(name, input) {
  return IS_CLOUDFLARE ? cloudflareCall(name, input) : serverlessCall(name, input);
}
