import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { move } from '../lib/service.js';

export default wrap(async (input, user) => move(repo, user, input));
