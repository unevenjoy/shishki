import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { quickMatch } from '../lib/service.js';

export default wrap(async (input, user) => quickMatch(repo, user));
