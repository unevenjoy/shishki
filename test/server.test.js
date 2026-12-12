import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import WebSocket from 'ws';

import { createApp } from '../server/index.js';
import { randomMove, totalCones } from '../web/game.js';

function createClient(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const inbox = [];
  const waiters = [];

  ws.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const index = waiters.findIndex((waiter) => waiter.predicate(message));
    if (index !== -1) {
      const [waiter] = waiters.splice(index, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(message);
      return;
    }
    inbox.push(message);
  });

  const waitFor = (predicate, timeout = 4000) =>
    new Promise((resolve, reject) => {
      const index = inbox.findIndex(predicate);
      if (index !== -1) {
        resolve(inbox.splice(index, 1)[0]);
        return;
      }
      const waiter = {
        predicate,
        resolve,
        timer: null,
      };
      waiter.timer = setTimeout(() => {
        const at = waiters.indexOf(waiter);
        if (at !== -1) waiters.splice(at, 1);
        reject(new Error('timeout waiting for message'));
      }, timeout);
      waiters.push(waiter);
    });

  return {
    ws,
    open: new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
    }),
    send: (payload) => ws.send(JSON.stringify(payload)),
    waitFor,
    clear: () => {
      inbox.length = 0;
    },
    closed: new Promise((resolve) => ws.on('close', resolve)),
    close: () => ws.close(),
  };
}

function signInitData(token, user) {
  const params = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'AAHtest',
    user: JSON.stringify(user),
  };
  const dataCheckString = Object.keys(params)
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex');
  return new URLSearchParams({ ...params, hash }).toString();
}

async function setupServer() {
  const app = createApp({
    devMode: true,
    botToken: '',
    botUsername: '',
    reconnectMs: 500,
    roomTtlMs: 5000,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();
  return { ...app, port };
}

test('WebSocket: двое играют партию до конца', async () => {
  const { server, wss, port } = await setupServer();
  const alice = createClient(port);
  const bob = createClient(port);

  try {
    await Promise.all([alice.open, bob.open]);

    alice.send({ t: 'hello', devId: 'alice', devName: 'Алиса' });
    bob.send({ t: 'hello', devId: 'bob', devName: 'Боб' });
    const helloA = await alice.waitFor((m) => m.t === 'hello');
    const helloB = await bob.waitFor((m) => m.t === 'hello');
    assert.equal(helloA.user.name, 'Алиса');
    assert.equal(helloB.devMode, true);

    alice.send({ t: 'create' });
    const waiting = await alice.waitFor((m) => m.t === 'state');
    assert.equal(waiting.room.status, 'waiting');
    const code = waiting.room.code;

    bob.send({ t: 'join', code: code.toLowerCase() });
    const [stateA, stateB] = await Promise.all([
      alice.waitFor((m) => m.t === 'state' && m.room.status === 'playing'),
      bob.waitFor((m) => m.t === 'state' && m.room.status === 'playing'),
    ]);
    assert.equal(stateA.room.you, 0);
    assert.equal(stateB.room.you, 1);
    alice.clear();
    bob.clear();

    // Не свой ход — сервер обязан отказать.
    bob.send({ t: 'move', row: 0, indexes: [0] });
    const refusal = await bob.waitFor((m) => m.t === 'error');
    assert.equal(refusal.code, 'not_your_turn');

    let view = stateA.room;
    let guard = 0;
    while (view.status === 'playing' && guard < 40) {
      const current = view.turn === 0 ? alice : bob;
      const move = randomMove(view.rows);
      assert.ok(move);
      current.send({ t: 'move', row: move.row, indexes: move.indexes });
      const [nextA, nextB] = await Promise.all([
        alice.waitFor((m) => m.t === 'state'),
        bob.waitFor((m) => m.t === 'state'),
      ]);
      assert.deepEqual(nextA.room.rows, nextB.room.rows);
      assert.equal(nextA.room.winner, nextB.room.winner);
      view = nextA.room;
      guard += 1;
    }

    assert.equal(view.status, 'finished');
    assert.equal(totalCones(view.rows), 1);
    assert.ok(view.winner === 0 || view.winner === 1);
    assert.equal(view.wins[view.winner], 1);
    assert.ok(view.rematch.length === 2);
  } finally {
    alice.close();
    bob.close();
    wss.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('HTTP: конфиг и статика', async () => {
  const { server, wss, port } = await setupServer();
  try {
    const configResponse = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(configResponse.status, 200);
    const config = await configResponse.json();
    assert.equal(config.devMode, true);

    const pageResponse = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(pageResponse.status, 200);
    assert.match(pageResponse.headers.get('content-type'), /text\/html/);
    const html = await pageResponse.text();
    assert.match(html, /Шишки/);

    const missing = await fetch(`http://127.0.0.1:${port}/nope.js`);
    assert.equal(missing.status, 404);
  } finally {
    wss.close();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('WebSocket: вход по подписи Telegram и отказ без неё', async () => {
  const token = '123456:TEST-TOKEN';
  const app = createApp({
    devMode: false,
    botToken: token,
    botUsername: 'test_bot',
    reconnectMs: 500,
    roomTtlMs: 5000,
  });
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const { port } = app.server.address();

  const player = createClient(port);
  const stranger = createClient(port);

  try {
    await Promise.all([player.open, stranger.open]);

    player.send({
      t: 'hello',
      initData: signInitData(token, { id: 7, first_name: 'Иван', last_name: 'Шишкин' }),
    });
    const hello = await player.waitFor((m) => m.t === 'hello');
    assert.equal(hello.user.name, 'Иван Шишкин');
    assert.equal(hello.devMode, false);
    assert.equal(hello.botUsername, 'test_bot');

    stranger.send({ t: 'hello', devId: 'fake' });
    const refusal = await stranger.waitFor((m) => m.t === 'error');
    assert.equal(refusal.code, 'unauthorized');
    const closed = await stranger.closed;
    assert.equal(closed, 4003);
  } finally {
    player.close();
    app.wss.close();
    await new Promise((resolve) => app.server.close(resolve));
  }
});
