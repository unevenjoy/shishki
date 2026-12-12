import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { leave } from '../lib/service.js';

export default wrap(async (input, user) => leave(repo, user));
