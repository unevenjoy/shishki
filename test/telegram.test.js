import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

import {
  cleanName,
  makeUserFromTelegram,
  safePhotoUrl,
  validateInitData,
} from '../server/telegram.js';

const TOKEN = '123456789:AAExampleTokenForTestsOnly';

function sign(params, token = TOKEN) {
  const dataCheckString = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  return createHmac('sha256', secret).update(dataCheckString).digest('hex');
}

function makeInitData(user, options = {}) {
  const params = {
    auth_date: String(options.authDate ?? Math.floor(Date.now() / 1000)),
    query_id: 'AAHdF6IQAAAAAN0Xohm',
    user: JSON.stringify(user),
    ...options.extra,
  };
  const hash = sign(params);
  return new URLSearchParams({ ...params, hash }).toString();
}

const USER = {
  id: 42,
  first_name: 'Иван',
  last_name: 'Шишкин',
  username: 'ivan',
  photo_url: 'https://t.me/i/userpic/320/abc.jpg',
};

test('валидный initData подтверждается', () => {
  const result = validateInitData(makeInitData(USER), TOKEN);
  assert.equal(result.ok, true);
  assert.equal(result.user.id, 42);
});

test('подпись с полем signature тоже проверяется', () => {
  const initData = makeInitData(USER, { extra: { signature: 'base64url-signature' } });
  assert.equal(validateInitData(initData, TOKEN).ok, true);
});

test('подмена данных ломает подпись', () => {
  const initData = makeInitData(USER);
  const tampered = initData.replace(/user=[^&]+/, `user=${encodeURIComponent(JSON.stringify({ ...USER, id: 1 }))}`);
  const result = validateInitData(tampered, TOKEN);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'bad_hash');
});

test('чужой токен не подходит', () => {
  const initData = makeInitData(USER);
  const result = validateInitData(initData, '999:other');
  assert.equal(result.ok, false);
});

test('старые данные не принимаются', () => {
  const initData = makeInitData(USER, { authDate: Math.floor(Date.now() / 1000) - 60 * 60 * 48 });
  const result = validateInitData(initData, TOKEN);
  assert.equal(result.ok, false);
  assert.equal(result.error, 'expired');
});

test('без хеша и без данных — отказ', () => {
  assert.equal(validateInitData('', TOKEN).error, 'missing_init_data');
  assert.equal(validateInitData('user=%7B%7D', TOKEN).error, 'missing_hash');
});

test('имя чистится, фото — только https', () => {
  assert.equal(cleanName('  Иван \n Шишкин  '), 'Иван Шишкин');
  assert.equal(cleanName(''), 'Игрок');
  assert.equal(cleanName('x'.repeat(80)).length, 24);
  assert.equal(safePhotoUrl('https://t.me/a.jpg'), 'https://t.me/a.jpg');
  assert.equal(safePhotoUrl('http://t.me/a.jpg'), null);
  assert.equal(safePhotoUrl('javascript:alert(1)'), null);
});

test('пользователь Telegram превращается в игрока', () => {
  const user = makeUserFromTelegram(USER);
  assert.equal(user.id, 'tg:42');
  assert.equal(user.name, 'Иван Шишкин');
  assert.equal(user.photo, 'https://t.me/i/userpic/320/abc.jpg');
  assert.equal(user.isTelegram, true);
});
