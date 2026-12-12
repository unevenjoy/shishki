import test from 'node:test';
import assert from 'node:assert/strict';

import { detectTransport } from '../web/transport-mode.js';

test('GitHub Pages всегда статичен', () => {
  assert.equal(detectTransport('unevenjoy.github.io', ''), 'static');
  assert.equal(detectTransport('unevenjoy.github.io', '?transport=serverless'), 'static');
  assert.equal(detectTransport('pages.github.io', '?transport=ws'), 'static');
});

test('tgcloud.ai — Telegram Serverless', () => {
  assert.equal(detectTransport('app123.tgcloud.ai', ''), 'serverless');
  assert.equal(detectTransport('app123.tgcloud.ai', '?transport=ws'), 'ws');
});

test('локально по умолчанию WebSocket, но можно переключить', () => {
  assert.equal(detectTransport('localhost', ''), 'ws');
  assert.equal(detectTransport('127.0.0.1:3000', ''), 'ws');
  assert.equal(detectTransport('localhost', '?static=1'), 'static');
  assert.equal(detectTransport('localhost', '?transport=static'), 'static');
  assert.equal(detectTransport('localhost', '?transport=serverless'), 'serverless');
});

test('обычный домен не становится статикой случайно', () => {
  assert.equal(detectTransport('example.com', ''), 'ws');
  assert.equal(detectTransport('example.com', '?static=1'), 'static');
});
