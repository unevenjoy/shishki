/**
 * Какой транспорт использовать. Чистая функция — удобно тестировать.
 * GitHub Pages = статика без бэкенда, tgcloud.ai = Telegram Serverless.
 */
export function detectTransport(hostname, search = '') {
  const params = new URLSearchParams(search || '');
  const host = String(hostname || '');

  if (params.get('static') === '1' || params.get('transport') === 'static') return 'static';
  if (/(^|\.)github\.io$/i.test(host)) return 'static';

  const forced = params.get('transport');
  if (forced === 'serverless' || forced === 'ws') return forced;

  if (/(^|\.)tgcloud\.ai$/i.test(host)) return 'serverless';
  return 'ws';
}
