import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { joinRoom } from '../lib/service.js';

export default wrap(async (input, user) => joinRoom(repo, user, input.code));
