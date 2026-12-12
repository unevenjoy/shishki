/**
 * Serverless-модули не могут импортировать файлы за пределами tgcloud/,
 * поэтому правила игры копируются из web/game.js в tgcloud/lib/game.js.
 * Запускается перед деплоем; тест следит, чтобы копии не разъехались.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');
const source = path.join(root, 'web', 'game.js');
const target = path.join(root, 'tgcloud', 'lib', 'game.js');

fs.copyFileSync(source, target);
console.log('web/game.js → tgcloud/lib/game.js');
