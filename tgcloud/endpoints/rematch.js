import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { rematch } from '../lib/service.js';

export default wrap(async (input, user) => rematch(repo, user, input.code));
