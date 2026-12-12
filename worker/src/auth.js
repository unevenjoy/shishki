const encoder = new TextEncoder();

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return new Uint8Array(signature);
}

/**
 * Проверка Telegram WebApp initData: secret = HMAC("WebAppData", bot_token),
 * hash = HMAC(secret, data_check_string). Тот же алгоритм, что на Node-сервере.
 */
export async function verifyInitData(initData, botToken, options = {}) {
  if (!initData || !botToken) return null;
  const maxAge = options.maxAgeSeconds ?? 60 * 60 * 24;

  let params;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return null;
  }

  const hash = params.get('hash');
  if (!hash) return null;
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secret = await hmac(encoder.encode('WebAppData'), botToken);
  const expected = toHex(await hmac(secret, dataCheckString));
  if (!safeEqual(expected, hash)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) return null;
  if (maxAge > 0 && Math.abs(Date.now() / 1000 - authDate) > maxAge) return null;

  try {
    const user = JSON.parse(params.get('user') || 'null');
    return user && typeof user.id === 'number' ? user : null;
  } catch {
    return null;
  }
}

function cleanName(value, fallback = 'Игрок') {
  const name = String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return name || fallback;
}

function decodeHeader(value) {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

/** Достаёт пользователя из initData (прод) или dev-заголовков (локально). */
export async function userFromRequest(request, env, options = {}) {
  const initData = decodeHeader(request.headers.get('x-telegram-init-data'));
  const telegramUser = await verifyInitData(initData, env.BOT_TOKEN, options);
  if (telegramUser) {
    return {
      id: telegramUser.id,
      name: cleanName([telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' '), 'Эльф'),
      photo: typeof telegramUser.photo_url === 'string' ? telegramUser.photo_url : null,
    };
  }

  if (env.DEV_MODE === '1') {
    const rawId = String(request.headers.get('x-cones-dev-id') || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!rawId) return null;
    return {
      id: `dev:${rawId.slice(0, 64)}`,
      name: cleanName(decodeHeader(request.headers.get('x-cones-dev-name')), 'Гость'),
      photo: null,
    };
  }

  return null;
}
