/**
 * Запускает локальный wrangler с конфигом и кэшем внутри проекта.
 * Так работает и в песочнице, и при обычном запуске: OAuth-токен Cloudflare
 * лежит в .wrangler-config/ и переиспользуется всеми командами.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const wrangler = path.join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

const result = spawnSync(process.execPath, [wrangler, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: {
    ...process.env,
    XDG_CONFIG_HOME: path.join(root, '.wrangler-config'),
    XDG_CACHE_HOME: path.join(root, '.wrangler-cache'),
    WRANGLER_SEND_METRICS: 'false',
  },
});

process.exit(result.status ?? 1);
