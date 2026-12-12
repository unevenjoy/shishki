import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import { userFromRequest, verifyInitData } from '../worker/src/auth.js';

const TOKEN = '123456789:AAWorkerTestToken';

function sign(params) {
  const dcs = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
  return createHmac('sha256', secret).update(dcs).digest('hex');
}

function makeInitData(user, authDate = Math.floor(Date.now() / 1000)) {
  const params = {
    auth_date: String(authDate),
    query_id: 'AAHworker',
    user: JSON.stringify(user),
  };
  return new URLSearchParams({ ...params, hash: sign(params) }).toString();
}

const USER = { id: 42, first_name: 'Иван', last_name: 'Шишкин' };

test('Worker: валидный initData подтверждается', async () => {
  const user = await verifyInitData(makeInitData(USER), TOKEN);
  assert.equal(user.id, 42);
});

test('Worker: подмена и просрочка отклоняются', async () => {
  const valid = makeInitData(USER);
  const tampered = valid.replace(/user=[^&]+/, `user=${encodeURIComponent(JSON.stringify({ ...USER, id: 1 }))}`);
  assert.equal(await verifyInitData(tampered, TOKEN), null);
  assert.equal(await verifyInitData(makeInitData(USER, 1), TOKEN), null);
  assert.equal(await verifyInitData('', TOKEN), null);
});

test('Worker: пользователь из Telegram и гостевой режим', async () => {
  const headers = {
    'x-telegram-init-data': encodeURIComponent(makeInitData(USER)),
  };
  const request = new Request('https://api.example/api/getState', { method: 'POST', headers });
  const telegram = await userFromRequest(request, { BOT_TOKEN: TOKEN, DEV_MODE: '0' });
  assert.equal(telegram.id, 42);
  assert.equal(telegram.name, 'Иван Шишкин');

  const devRequest = new Request('https://api.example/api/getState', {
    method: 'POST',
    headers: {
      'x-cones-dev-id': 'guest-1',
      'x-cones-dev-name': encodeURIComponent('Гость'),
    },
  });
  const dev = await userFromRequest(devRequest, { BOT_TOKEN: TOKEN, DEV_MODE: '1' });
  assert.equal(dev.id, 'dev:guest-1');
  assert.equal(dev.name, 'Гость');
  assert.equal(await userFromRequest(devRequest, { BOT_TOKEN: TOKEN, DEV_MODE: '0' }), null);
});
