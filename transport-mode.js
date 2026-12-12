/**
 * Какой транспорт использовать. Чистая функция — удобно тестировать.
 * GitHub Pages = статика без бэкенда, tgcloud.ai = Telegram Serverless.
 */
export function detectTransport(hostname, search = '', options = {}) {
  const params = new URLSearchParams(search || '');
  const host = String(hostname || '');
  const cloudflareUrl = options.cloudflareUrl || '';

  if (params.get('static') === '1' || params.get('transport') === 'static') return 'static';

  const forced = params.get('transport');
  if (forced === 'cloudflare' || forced === 'serverless' || forced === 'ws') return forced;

  if (/(^|\.)tgcloud\.ai$/i.test(host)) return 'serverless';
  if (/(^|\.)github\.io$/i.test(host)) return cloudflareUrl ? 'cloudflare' : 'static';
  return 'ws';
}
