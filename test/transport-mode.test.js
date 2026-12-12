import test from 'node:test';
import assert from 'node:assert/strict';

import { detectTransport } from '../web/transport-mode.js';

test('GitHub Pages: статика или Cloudflare API', () => {
  assert.equal(detectTransport('unevenjoy.github.io', ''), 'static');
  assert.equal(
    detectTransport('unevenjoy.github.io', '', { cloudflareUrl: 'https://api.example.workers.dev' }),
    'cloudflare',
  );
  assert.equal(
    detectTransport('unevenjoy.github.io', '?static=1', {
      cloudflareUrl: 'https://api.example.workers.dev',
    }),
    'static',
  );
  assert.equal(detectTransport('pages.github.io', '?transport=cloudflare'), 'cloudflare');
});

test('Cloudflare можно включить принудительно', () => {
  assert.equal(detectTransport('localhost', '?transport=cloudflare'), 'cloudflare');
  assert.equal(detectTransport('example.com', '?transport=cloudflare'), 'cloudflare');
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
