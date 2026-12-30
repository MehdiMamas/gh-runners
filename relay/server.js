// Entry point for any computer with Node.js: node server.js
import { allowedIds } from './lib/allow.js';
import { verifyGithubToken } from './lib/github.js';
import { createRelay } from './lib/relay.js';

if (allowedIds().size === 0) {
  console.error('Set ALLOWED_IDS to your GitHub account id (gh api user --jq .id), or nobody can use this relay.');
  process.exit(1);
}
const port = Number(process.env.PORT || 8080);
const host = process.env.HOST || '127.0.0.1';
createRelay({ verify: (token) => verifyGithubToken(token) }).listen(port, host, () => {
  console.log(`gh-runners relay on http://${host}:${port}`);
});
