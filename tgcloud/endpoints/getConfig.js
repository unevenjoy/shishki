import { api } from 'sdk';
import { wrap } from '../lib/endpoint.js';
import { APP_SHORT_NAME } from '../lib/settings.js';

export default wrap(async () => {
  const me = await api.getMe();
  return {
    botUsername: me.username || null,
    botAppName: APP_SHORT_NAME,
    serverless: true,
  };
});
