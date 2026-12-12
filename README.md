# 🌲 Шишки — Telegram Mini App

«Шишки» — игра грибных эльфов из книги «Сказки тёмного леса». Пять рядов по пять
шишек, за ход можно взять любое количество шишек из одного ряда, а кому останется
последняя — тот идёт за дровами.

Онлайн-версия для Telegram: можно позвать конкретного друга по ссылке, найти
случайного соперника или сыграть одному. Режимов четыре: **GitHub Pages**
(соло), **Cloudflare Workers** (временный онлайн, пока Serverless в waitlist),
**Telegram Serverless** (когда откроется доступ) и **свой Node.js-сервер с
WebSocket**.

| Дом | Партия | Финал |
| --- | --- | --- |
| <img src="docs/home.png" width="220" alt="Главный экран"> | <img src="docs/game.png" width="220" alt="Партия"> | <img src="docs/result.png" width="220" alt="Финал"> |

## Что умеет

- **Игра вдвоём через Telegram** — комната на двоих, приглашение ссылкой или
  четырёхбуквенным кодом. Состояние считает сервер.
- **Случайный соперник** — очередь подбора: кто первый освободился, тот и сядет.
- **Реванш** — по согласию обоих, первый ход переходит другому.
- **Одиночные режимы** — с эльфом (минимакс) и на одном устройстве. Первый
  ход разыгрывается случайно, так что эльф тоже может начать.
- **Счёт по победам** — карточки показывают, сколько партий каждый выиграл в
  серии; реванш сохраняет счёт.
- **GitHub Pages** — статический деплой без бэкенда. Без API клиент сам прячет
  онлайн-кнопки и оставляет игру с эльфом.
- **Временный онлайн на Cloudflare Workers** — те же endpoints и снимки стола,
  что у Serverless, только D1 вместо его SQLite. Сайт остаётся на Pages.
- **Четыре режима** — GitHub Pages, Cloudflare, Telegram Serverless (HTTP
  endpoints + polling) и WebSocket на своём сервере.
- **Без VPS** — и Serverless, и Cloudflare-вариант не требуют своего сервера.
- **Проверка initData** — в Serverless её делает платформа, в Cloudflare Worker
  и на своём сервере — HMAC-подпись по алгоритму Telegram.
- Тёмный лес, шишки, haptic-отклик и адаптив под маленькие экраны.

## Правила

На поле 5 рядов по 5 шишек. Игроки по очереди берут любое количество шишек из
одного горизонтального ряда — хоть с краю, хоть вразбивку.

Последнюю шишку брать нельзя: кто вынужден её взять — проиграл. Партия
заканчивается, когда на поле остаётся одна шишка.

## Быстрый старт локально

```bash
npm install
npm start
# → http://localhost:3000
```

Если `BOT_TOKEN` не задан, сервер сам включает гостевой режим: имя можно задать
параметром `?name=Алиса`.

Чтобы сыграть вдвоём, нужны **два разных профиля браузера** (обычное окно и
инкогнито): личность гостя хранится в `localStorage`.

1. Окно 1: `http://localhost:3000/?name=Алиса` → «Позвать друга».
2. Окно 2: `http://localhost:3000/?name=Боб` → «Ввести код стола».
3. Код — четыре буквы на экране первого окна.

Локально можно проверить и **Serverless-ветку** — с эмулятором endpoints в
памяти, без бота и деплоя:

```
http://localhost:3000/?transport=serverless&name=Алиса
```

Один и тот же клиентский код будет ходить не по WebSocket, а в `/api/*`; так
удобно ловить ошибки до `push`.

## GitHub Pages: соло-режим

Сайт живёт на GitHub Pages. Пока в `web/config.js` не указан адрес Cloudflare
Worker, клиент на `*.github.io` включает статический режим: остаётся «Сыграть с
эльфом», онлайн-кнопки скрыты, бэкенд не опрашивается. После подключения Worker
те же страницы включают мультиплеер.

**Живой сайт:** https://unevenjoy.github.io/shishki/  
**Репозиторий:** https://github.com/unevenjoy/shishki  
**Игровой API:** https://shishki-api.unevenjoy.workers.dev  
**Бот:** [@elvencones_bot](https://t.me/elvencones_bot) (short name `cones`)

### Первый деплой

```bash
gh auth login -h github.com          # если токен истёк
gh repo create shishki --public --source=. --remote=origin --push
npm run deploy:pages
```

`deploy:pages` собирает ветку `gh-pages` из `web/`, настраивает источник Pages и
печатает адрес:

```
https://<логин>.github.io/shishki/
```

Репозиторий должен быть публичным: на бесплатном плане Pages для приватных
репозиториев недоступен. Если `gh` не смог включить Pages, сделайте это руками:
**Settings → Pages → Deploy from a branch → `gh-pages` / (root)**.

### Обновление

```bash
git add -A
git commit -m "…"
git push
npm run deploy:pages
```

### Telegram

В BotFather → `/newapp` укажите Web App URL, равный адресу Pages. Игра откроется
в Telegram как обычный Mini App, но пока только с эльфом. Когда появится доступ
к Serverless, поменяйте URL на `https://app<id>.tgcloud.ai/` — онлайн включится
автоматически, по домену.

Локально статический режим проверяется так:

```
http://localhost:3000/?static=1
```

## Временный онлайн: Cloudflare Workers

Сейчас этот вариант уже задеплоен:

- **API:** https://shishki-api.unevenjoy.workers.dev
- **Бот:** [@elvencones_bot](https://t.me/elvencones_bot), short name `cones`
- **Mini App:** https://unevenjoy.github.io/shishki/

Открывайте `https://t.me/elvencones_bot/cones` в Telegram — там доступны
онлайн-столы. Обычная веб-страница без Telegram показывает соло-режим.

Пока Telegram Serverless в waitlist, мультиплеер работает на Cloudflare Worker
с базой D1. Сайт остаётся статикой на GitHub Pages, Worker отвечает на те же
endpoints, что Serverless, и клиент так же раз в 1,5 секунды забирает `getState`.

```
GitHub Pages (web/) ──fetch──> Worker /api/<endpoint> ──> tgcloud/lib/service.js
                                      │
                                      └── D1: rooms + queue
```

- **Один и тот же код игры**: `tgcloud/lib/service.js`, `game.js` и
  `room-record.js` используются и Worker'ом, и будущим Serverless.
- **Те же endpoints и снимки**: `createRoom`, `joinRoom`, `quickMatch`,
  `cancelQuick`, `move`, `rematch`, `leaveRoom`, `getState`, `getConfig`.
- **Та же авторизация по смыслу**: Worker проверяет подпись `initData` с
  `BOT_TOKEN`; на Serverless это делает платформа.
- **Те же приглашения**: deep link `t.me/<бот>/<app>?startapp=room_CODE`.
  Кнопка «Позвать друга» использует `Telegram.WebApp.openTelegramLink`, чтобы
  отправить ссылку в выбранный чат.
- **Тот же polling**: 1,5 секунды; брошенные столы закрывает cron Worker'а.

### Деплой Worker'а

```bash
npm run worker:login             # OAuth Cloudflare, один раз
npm run worker:d1:create         # создаёт базу shishki, печатает database_id
```

Скопируйте `database_id` из вывода в `worker/wrangler.jsonc` (поле `database_id`).

```bash
npm run worker:migrate:remote    # таблицы rooms и queue
npm run worker:secret            # вставьте BOT_TOKEN вашего бота
npm run worker:deploy            # печатает https://shishki-api.<account>.workers.dev
npm run worker:tail              # логи Worker'а: ошибки, запросы, initData
```

В `worker/wrangler.jsonc` проверьте:

- `BOT_USERNAME` — можно оставить пустым, Worker спросит `getMe`;
- `APP_SHORT_NAME` — `cones`, если такое short name у Mini App;
- `ALLOWED_ORIGINS` — там должен быть `https://<логин>.github.io`;
- `DEV_MODE` — `0` для продакшена.

Затем пропишите адрес Worker'а в `web/config.js`:

```js
export const CLOUDFLARE_API_URL = 'https://shishki-api.<account>.workers.dev';
```

и обновите Pages:

```bash
npm run deploy:pages
```

После этого на `https://unevenjoy.github.io/shishki/` появятся онлайн-кнопки.
В BotFather → `/newapp` укажите **Web App URL = Pages-адрес**, short name
`cones`. Приглашение открывает Pages как Mini App, откуда клиент идёт в Worker.

### Локальная проверка Worker'а

```bash
cp worker/.dev.vars.example worker/.dev.vars   # DEV_MODE=1
npm run worker:migrate:local
npm run worker:dev                             # http://127.0.0.1:8787
npm start                                      # http://localhost:3000
```

Откройте два профиля по адресу:

```
http://localhost:3000/?transport=cloudflare&api=http://127.0.0.1:8787&name=Алиса
```

`DEV_MODE=1` разрешает гостевые заголовки только для локальной разработки.
В продакшене обязательно `DEV_MODE=0` и настоящий `BOT_TOKEN`.

### Переход на Telegram Serverless

Когда откроется доступ:

1. Задеплойте `tgcloud/` как описано ниже.
2. Поменяйте Web App URL в BotFather на `https://app<id>.tgcloud.ai/`.
3. Клиент на домене `tgcloud.ai` сам выберет `Serverless.call` вместо Worker'а.

Игра, экраны, endpoints и формат состояния не меняются. Worker можно оставить
как резервный вариант или выключить.

## Деплой на Telegram Serverless (без VPS)

Telegram Serverless принимает JavaScript-модули, сам хостит статику Mini App и
даёт SQLite. Подходит для пошаговой игры: вместо WebSocket клиент вызывает
endpoints и раз в 1,5 секунды забирает состояние.

### 1. Бот и доступ

1. В [@BotFather](https://t.me/botfather) создайте бота (`/newbot`).
2. Откройте бота → **Serverless** → включите.
3. Там же возьмите **CLI Access → Access token** вида `app123:secret...`.

### 2. Логин и деплой

```bash
npm install
npm run serverless:login     # npx tgcloud login — один раз
npm run deploy:serverless    # синхронизирует правила и делает tgcloud push
npm run serverless:migrate   # создаёт таблицы rooms и queue
```

`push` напечатает адрес приложения:

```
https://app<id>.tgcloud.ai/
```

Этот адрес и есть Mini App — ни домен, ни туннель, ни VPS не нужны.

### 3. BotFather

1. `/newapp` → выберите бота.
2. **Web App URL** — адрес `https://app<id>.tgcloud.ai/` из шага 2.
3. Short name — `cones` (или поменяйте `APP_SHORT_NAME` в
   `tgcloud/lib/settings.js` и сделайте `push`).
4. Иконка — можно загрузить `docs/bot-icon.png`.
5. По желанию: `/setmenubutton` → тот же URL, чтобы игра открывалась с кнопки
   в чате.

Открывайте `https://t.me/<бот>/<app>` и зовите друга.

### Как это работает

```
tgcloud/
  schema.js            rooms + queue (SQLite)
  lib/service.js       правила комнат, ходы, реванш, очередь
  lib/repo.js          запросы к базе (Drizzle-подобный sdk/db)
  lib/game.js          копия web/game.js (создаётся sync-game)
  endpoints/           createRoom, joinRoom, quickMatch, move, getState, …
  tasks/cleanup.js     уборка брошенных столов и очереди
```

- Клиент вызывает `Telegram.WebApp.Serverless.call('move', …)`; платформа сама
  проверяет `initData` и передаёт пользователя в `ctx.initData.user`.
- После действия клиент сразу получает свежий снимок стола, а в ожидании
  соперника опрашивает `getState` каждые 1,5 секунды.
- Ходы защищены optimistic concurrency: `revision` в `WHERE`, поэтому двойной
  тап или два одновременных хода не применятся дважды.
- В `tgcloud.jsonc` включена статика `web/` и cron-задача `cleanup`.
- Пока вкладка скрыта, polling останавливается; при возврате — сразу
  догоняет состояние.

Ограничения Serverless-режима: нет мгновенного push-события (задержка до
~1,5 с), нет presence — если соперник закрыл приложение, партия закроется
задачей очистки (10 минут без ходов; ожидание стола — 30 минут). Всё это
настраивается в `tgcloud/lib/service.js`.

> После правок `web/game.js` запускайте `npm run deploy:serverless` — он
> копирует правила в `tgcloud/lib/game.js`. Руками этот файл не редактируйте.

## Свой сервер (WebSocket)

Этот вариант остаётся для локальной разработки и для VPS: обмен мгновенный,
есть переподключение за две минуты и «соперник потерял связь» в реальном
времени.

### 1. Бот

`/newbot` → токен `123456789:AA...`.

### 2. HTTPS-туннель (для локальной проверки)

```bash
cloudflared tunnel --url http://localhost:3000
```

Для постоянного хостинга — любой HTTPS с поддержкой WebSocket (VPS, Render,
Fly.io, Docker).

### 3. Настройки

```bash
cp .env.example .env
```

```env
BOT_TOKEN=123456789:AA...
PUBLIC_URL=https://random-words.trycloudflare.com
BOT_USERNAME=my_cones_bot
BOT_APP_NAME=cones
DEV_MODE=0
```

### 4. Mini App в BotFather

1. `/newapp` → бот → **Web App URL** = `PUBLIC_URL`.
2. Short name — `cones`.
3. Кнопка меню: `npm run setup:bot`.

### 5. Запуск

```bash
npm start          # приложение и WebSocket
npm run bot        # отдельный процесс: /start и приглашения
```

## Переменные окружения (серверный вариант)

| Переменная | По умолчанию | Зачем |
| --- | --- | --- |
| `PORT` | `3000` | Порт HTTP-сервера |
| `HOST` | `0.0.0.0` | Интерфейс прослушивания |
| `BOT_TOKEN` | — | Токен бота; без него включается гостевой режим |
| `BOT_USERNAME` | определяется через `getMe` | Имя бота без `@` для ссылок |
| `BOT_APP_NAME` | — | Short name Mini App для ссылок `t.me/bot/app` |
| `PUBLIC_URL` | — | Публичный HTTPS-адрес |
| `DEV_MODE` | `1` без токена, иначе `0` | Разрешить вход без Telegram |
| `RECONNECT_MS` | `120000` | Сколько ждать пропавшего игрока |
| `ROOM_TTL_MS` | `3600000` | Сколько живёт завершённая комната |

В Serverless-режиме эти переменные не нужны: доступ к Bot API и базе даёт
платформа, а пользователя подтверждает `initData`.

## Как устроено

```
web/                    Mini App без сборки
  index.html            экраны
  app.js                UI, ходы, одиночные режимы
  transport.js          выбор Cloudflare / Serverless / WebSocket / static
  transport-mode.js     определение режима по домену
  config.js             адрес Cloudflare Worker (пусто — соло-режим)
  game.js               правила и минимакс-бот (общие с сервером)
  art.js                SVG-шишки, ветка, лес
tgcloud/                общая логика + Telegram Serverless: endpoints, SQLite
worker/                 Cloudflare Worker: auth, D1-репозиторий, endpoints
server/                 Node.js: WebSocket-сервер и dev-эмулятор Serverless
scripts/                sync-game, deploy-pages, обёртка wrangler
test/                   правила, комнаты, транспорты, подпись Telegram
```

Сервер — единственный источник правды: проверяет очередь хода, ряд, уже
забранные шишки и запрет последней. Клиент только рисует состояние.

Endpoints (общие для Cloudflare и Serverless): `createRoom`, `joinRoom`,
`quickMatch`, `cancelQuick`, `move`, `rematch`, `leaveRoom`, `getState`,
`getConfig`.

WebSocket-протокол: `hello`, `create`, `join`, `quick`, `cancel_quick`, `move`,
`rematch`, `leave` → `hello`, `state`, `queued`, `room_closed`, `left`, `error`.

## Тесты

```bash
npm test
```

43 теста: правила шишек, режимы транспорта, бот, комнаты и очередь на трёх
реализациях репозитория (память, Serverless SQLite, D1), optimistic concurrency,
очистка, полная партия двух WebSocket-клиентов, подпись initData в Node и в
Cloudflare Worker.

## Деплой через Docker (свой сервер)

```bash
docker build -t cones .
docker run --rm -p 3000:3000 --env-file .env cones
```

Наружу нужен HTTPS и WebSocket. После смены адреса обновите `PUBLIC_URL` и Web
App URL в BotFather.

## Ограничения

- Только 1×1, без зрителей и турниров.
- Serverless: задержка обновления до ~1,5 с и нет presence — брошенные столы
  закрываются по таймауту.
- Серверный вариант: комнаты в памяти процесса, при перезапуске активные партии
  пропадают.
- Гостевой режим небезопасен по своей природе: не включайте его в проде
  (`DEV_MODE=0`).

## Благодарности

- Правила и тексты — Djonny, «Сказки тёмного леса».
- Оригинальная браузерная игра — [peter-volkov/cones](https://github.com/peter-volkov/cones).
- Графика в этом проекте нарисована заново в SVG, иллюстрации оригинала не
  используются.
