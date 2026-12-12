import { wrap } from '../lib/endpoint.js';
import { repo } from '../lib/repo.js';
import { cancelQuick } from '../lib/service.js';

export default wrap(async (input, user) => cancelQuick(repo, user));
