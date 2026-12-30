// Entry point for Vercel.
import { createRelay } from '../lib/relay.js';
import { verifyGithubToken } from '../lib/github.js';

export default createRelay({ verify: (token) => verifyGithubToken(token) });
