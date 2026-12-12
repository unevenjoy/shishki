import { userFromRequest } from './auth.js';
import { createD1Repo } from './d1-repo.js';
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
} from '../../tgcloud/lib/service.js';

const ACTIONS = {
  createRoom: (repo, user) => createRoom(repo, user),
  joinRoom: (repo, user, input) => joinRoom(repo, user, input.code),
  quickMatch: (repo, user) => quickMatch(repo, user),
  cancelQuick: (repo, user) => cancelQuick(repo, user),
  move: (repo, user, input) => move(repo, user, input),
  rematch: (repo, user, input) => rematch(repo, user, input.code),
  leaveRoom: (repo, user) => leave(repo, user),
  getState: (repo, user, input) => getState(repo, user, input),
};

function corsHeaders(env, origin) {
  const configured = String(env.ALLOWED_ORIGINS || '*')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  let allowOrigin = '*';
  if (configured.length > 0 && configured[0] !== '*') {
    allowOrigin = origin && configured.includes(origin) ? origin : configured[0];
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers':
      'content-type, x-telegram-init-data, x-cones-dev-id, x-cones-dev-name',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(payload, status, cors) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...cors },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(env, origin);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (url.pathname === '/api/health') {
      return json({ ok: true }, 200, cors);
    }
    if (!url.pathname.startsWith('/api/')) {
      return json({ error: 'not_found' }, 404, cors);
    }
    if (request.method !== 'POST') {
      return json({ error: 'method_not_allowed' }, 405, cors);
    }

    const name = url.pathname.slice('/api/'.length);

    if (name === 'getConfig') {
      let botUsername = env.BOT_USERNAME || null;
      if (!botUsername && env.BOT_TOKEN) {
        try {
          const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getMe`);
          const data = await response.json();
          botUsername = data?.result?.username || null;
        } catch {
          // имя бота не критично: ссылку можно собрать вручную
        }
      }
      return json(
        {
          botUsername,
          botAppName: env.APP_SHORT_NAME || 'cones',
          cloudflare: true,
        },
        200,
        cors,
      );
    }

    const action = ACTIONS[name];
    if (!action) {
      return json({ code: 'not_found', message: 'Неизвестный endpoint.' }, 404, cors);
    }

    const user = await userFromRequest(request, env);
    if (!user) {
      return json(
        { code: 'unauthorized', message: 'Открой игру через Telegram.' },
        401,
        cors,
      );
    }

    let input = {};
    try {
      input = await request.json();
    } catch {
      input = {};
    }

    try {
      const result = await action(createD1Repo(env.DB), user, input || {});
      return json(result, 200, cors);
    } catch (error) {
      if (error && typeof error.code === 'string') {
        return json({ code: error.code, message: error.message }, 400, cors);
      }
      console.error('[worker]', error);
      return json(
        { code: 'server_error', message: 'Что-то сломалось в лесу.' },
        500,
        cors,
      );
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      cleanup(createD1Repo(env.DB)).catch((error) => console.error('[cleanup]', error)),
    );
  },
};
