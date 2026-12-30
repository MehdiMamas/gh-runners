import { createHash } from 'node:crypto';
import { allowedIds } from './allow.js';

const TTL_MS = 10 * 60 * 1000;
const cache = new Map(); // sha256(token) -> { login, exp }; login is null for an account not allowed here

// Returns the GitHub login for a token, or null when the token is bad or its
// account is not in allowed.
// Cached by sha256(token) for 10 minutes. Tests inject their own verify instead.
export async function verifyGithubToken(token, fetchFn = fetch, allowed = allowedIds()) {
  const key = createHash('sha256').update(token).digest('hex');
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.login;
  const res = await fetchFn('https://api.github.com/user', {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'gh-runners-relay',
    },
  });
  if (!res.ok) return null;
  const body = await res.json();
  if (!body || typeof body.login !== 'string' || !body.login) return null;
  const login = allowed.has(body.id) ? body.login : null;
  if (cache.size >= 1000) cache.clear();
  cache.set(key, { login, exp: Date.now() + TTL_MS });
  return login;
}
