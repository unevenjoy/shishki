import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { getState } from '../lib/service.js';

export default wrap(async (input, user) => getState(repo, user, input));
