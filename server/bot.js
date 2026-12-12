import { loadEnvFile, readConfig } from './config.js';
import { botApi } from './telegram.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const HELP_TEXT = [
  '🌲 <b>Шишки</b> — игра грибных эльфов.',
  '',
  'Пять рядов по пять шишек. За ход берут любое число шишек из одного ряда.',
  'Кому останется последняя шишка — тот идёт за дровами.',
  '',
  'Жми «Сесть за стол» и позови друга по ссылке.',
].join('\n');

function appUrl(config, roomCode) {
  const base = config.publicUrl.replace(/\/+$/, '');
  return roomCode ? `${base}/?room=${encodeURIComponent(roomCode)}` : base;
}

async function sendInvite(config, chatId, roomCode) {
  const url = appUrl(config, roomCode);
  await botApi(config.botToken, 'sendMessage', {
    chat_id: chatId,
    text: HELP_TEXT,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    reply_markup: {
      inline_keyboard: [[{ text: roomCode ? 'Сесть за стол' : 'Играть', web_app: { url } }]],
    },
  });
}

async function setup(config) {
  if (!config.publicUrl) {
    throw new Error('Укажи PUBLIC_URL в .env — без него Telegram не откроет игру');
  }
  await botApi(config.botToken, 'setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Играть',
      web_app: { url: config.publicUrl },
    },
  });
  await botApi(config.botToken, 'setMyCommands', {
    commands: [
      { command: 'start', description: 'Позвать друга за стол' },
      { command: 'play', description: 'Открыть игру' },
    ],
  });
  console.log('Готово: кнопка меню и команды настроены.');
}

async function poll(config) {
  if (!config.publicUrl) {
    throw new Error('Укажи PUBLIC_URL в .env — без него Telegram не откроет игру');
  }
  console.log('Бот слушает Telegram… (Ctrl+C, чтобы остановить)');
  let offset = 0;
  for (;;) {
    try {
      const updates = await botApi(config.botToken, 'getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message'],
      });
      for (const update of updates || []) {
        offset = Math.max(offset, update.update_id + 1);
        const message = update.message;
        if (!message || typeof message.text !== 'string') continue;
        const chatId = message.chat?.id;
        if (!chatId) continue;

        const [command, ...rest] = message.text.trim().split(/\s+/);
        if (command === '/start' || command === '/play') {
          const payload = (rest[0] || '').replace(/^room_?/i, '');
          const roomCode = /^[a-z0-9]{3,8}$/i.test(payload) ? payload.toUpperCase() : '';
          await sendInvite(config, chatId, roomCode);
        }
      }
    } catch (error) {
      console.error('[bot]', error.message);
      await sleep(3000);
    }
  }
}

async function main() {
  loadEnvFile();
  const config = readConfig();
  if (!config.botToken) {
    console.error('BOT_TOKEN не задан. Положи токен в .env или переменную окружения.');
    process.exit(1);
  }
  if (process.argv.includes('--setup')) {
    await setup(config);
    return;
  }
  await poll(config);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
