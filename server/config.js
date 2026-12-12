import fs from 'node:fs';
import path from 'node:path';

/** Читает .env рядом с корнем проекта, не перетирая уже заданные переменные. */
export function loadEnvFile(file = path.join(import.meta.dirname, '..', '.env')) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (!key || key in process.env) continue;
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return value === '1' || value === 'true' || value === 'yes';
}

export function readConfig(env = process.env) {
  const botToken = (env.BOT_TOKEN || '').trim();
  return {
    port: Number(env.PORT || 3000),
    host: env.HOST || '0.0.0.0',
    botToken,
    botUsername: (env.BOT_USERNAME || '').replace(/^@/, '').trim(),
    botAppName: (env.BOT_APP_NAME || '').replace(/^\//, '').trim(),
    publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
    devMode: bool(env.DEV_MODE, !botToken),
    roomTtlMs: Number(env.ROOM_TTL_MS || 1000 * 60 * 60),
    reconnectMs: Number(env.RECONNECT_MS || 1000 * 120),
  };
}
