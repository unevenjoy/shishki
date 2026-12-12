import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Проверка Telegram WebApp initData по алгоритму из документации:
 * secret = HMAC_SHA256("WebAppData", bot_token)
 * hash   = HMAC_SHA256(secret, data_check_string)
 */
export function validateInitData(initData, botToken, options = {}) {
  const maxAgeSeconds = options.maxAgeSeconds ?? 60 * 60 * 24;
  const now = options.now ?? Date.now();

  if (!botToken) return { ok: false, error: 'no_bot_token' };
  if (typeof initData !== 'string' || initData.length === 0) return { ok: false, error: 'missing_init_data' };
  if (initData.length > 8192) return { ok: false, error: 'init_data_too_large' };

  let params;
  try {
    params = new URLSearchParams(initData);
  } catch {
    return { ok: false, error: 'malformed_init_data' };
  }

  const hash = params.get('hash');
  if (!hash) return { ok: false, error: 'missing_hash' };
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');

  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(hash, 'utf8');
  if (expectedBuffer.length !== receivedBuffer.length) return { ok: false, error: 'bad_hash' };
  if (!timingSafeEqual(expectedBuffer, receivedBuffer)) return { ok: false, error: 'bad_hash' };

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) return { ok: false, error: 'bad_auth_date' };
  if (maxAgeSeconds > 0 && Math.abs(now / 1000 - authDate) > maxAgeSeconds) {
    return { ok: false, error: 'expired' };
  }

  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return { ok: false, error: 'bad_user' };
  }
  if (!user || typeof user.id !== 'number') return { ok: false, error: 'bad_user' };

  return { ok: true, user, authDate };
}

/** Ограничивает строку имени, убирая управляющие символы. */
export function cleanName(value, fallback = 'Игрок') {
  if (typeof value !== 'string') return fallback;
  const name = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return name || fallback;
}

/** Пропускает только https-аватарки. */
export function safePhotoUrl(value) {
  if (typeof value !== 'string' || value.length > 512) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function makeUserFromTelegram(tgUser) {
  const name = cleanName([tgUser.first_name, tgUser.last_name].filter(Boolean).join(' '), 'Эльф');
  return {
    id: `tg:${tgUser.id}`,
    name,
    photo: safePhotoUrl(tgUser.photo_url),
    isTelegram: true,
  };
}

/** Мини-обёртка над Bot API через fetch. */
export async function botApi(token, method, payload) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.ok !== true) {
    const description = data?.description || `HTTP ${response.status}`;
    throw new Error(`Bot API ${method}: ${description}`);
  }
  return data.result;
}
