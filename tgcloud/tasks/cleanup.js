import { repo } from '../lib/repo.js';
import { cleanup } from '../lib/service.js';

export default async function () {
  return cleanup(repo);
}
