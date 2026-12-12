import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { createRoom } from '../lib/service.js';

export default wrap(async (input, user) => createRoom(repo, user));
