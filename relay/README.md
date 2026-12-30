# Your own relay

Your PCs link to each other directly. If they can't, and you don't want to use [Tailscale](https://tailscale.com), they can meet through this small server instead. **You run it yourself. gh-runners has no shared one.**

It passes on data it can't read: the PCs encrypt it end to end. Each PC sends it a GitHub token, which it uses once to ask GitHub whose PC this is. It doesn't store or log the token, but only run it somewhere you trust.

## Run it

You need Node.js 22 or newer and an `https://` address that both PCs can reach.

1. Get your GitHub account id. Only the accounts you list can use the relay:

   ```sh
   gh api user --jq .id
   ```

2. Start it:

   ```sh
   cd relay
   npm install
   ALLOWED_IDS=<your id> npm start
   ```

   It listens on `127.0.0.1:8080`. Change that with `HOST` and `PORT`. Put a server that adds HTTPS in front of it, such as [Caddy](https://caddyserver.com): `caddy reverse-proxy --from relay.example.com --to localhost:8080`.

3. Tell your PCs, once, on any of them:

   ```sh
   gh-runners relay https://relay.example.com
   ```

   All PCs signed in to your GitHub account pick it up within a minute. `gh-runners relay` shows the setting and `gh-runners relay off` removes it.

**On Vercel instead:** import your fork, set the root directory to `relay` and add `ALLOWED_IDS` as an environment variable. Two PCs only meet when Vercel sends both to the same copy of the server, so a link can take a few tries.

## Protocol

`wss://<relay>/api/link?role=dial|accept&self=<id>&peer=<id>` with the header `Authorization: Bearer <GitHub token>`.

- Ids are 16 lowercase hex characters. Anything else, or a bad role: HTTP 400.
- The token is checked with `GET https://api.github.com/user`. The answer is kept for 10 minutes under the token's SHA-256. A bad token, or an account not in `ALLOWED_IDS`: HTTP 401.
- One `dial` and one `accept` of the same account and the same two ids are paired. Both get the text message `paired`, then binary messages pass unchanged. When one side closes, so does the other.
- No partner within 30 seconds: close code 4408. A newer `dial` for the same pair replaces the older one: 4409.
- Limits: 1 MiB per message, 20 waiting connections per account, 4 connections per pair (more: HTTP 429).
- `GET /api/health` answers `ok`.
