import { EndpointError } from 'sdk';
import { ServiceError } from './service.js';

function cleanName(value) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

/**
 * Обёртка endpoint'а: достаёт проверенного платформой пользователя,
 * превращает ServiceError в понятную Mini App ошибку.
 */
export function wrap(handler) {
  return async function (input, ctx) {
    try {
      const tgUser = ctx?.initData?.user;
      if (!tgUser || typeof tgUser.id !== 'number') throw new ServiceError('unauthorized');

      const user = {
        id: tgUser.id,
        name: cleanName([tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ')) || 'Игрок',
        photo: typeof tgUser.photo_url === 'string' ? tgUser.photo_url : null,
      };
      return await handler(input && typeof input === 'object' ? input : {}, user);
    } catch (error) {
      if (error instanceof ServiceError) {
        throw new EndpointError(error.message, { code: error.code });
      }
      throw error;
    }
  };
}
