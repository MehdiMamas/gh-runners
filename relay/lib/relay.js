import http from 'node:http';
import { WebSocketServer } from 'ws';

const ID = /^[0-9a-f]{16}$/;

export const DEFAULTS = {
  waitMs: 30_000,
  maxPayload: 1024 * 1024, // 1 MiB per message
  maxWaitingPerLogin: 20,
  maxPerPair: 4, // sockets per (login, pair), waiting or paired
};

// createRelay builds the http server. verify(token) -> login | null.
export function createRelay({ verify, ...opts }) {
  const cfg = { ...DEFAULTS, ...opts };
  const waiting = new Map(); // key -> { dial: ws|null, accept: ws[] }
  const waitingByLogin = new Map(); // login -> count
  const livePerKey = new Map(); // key -> count of open sockets

  const bump = (m, k, d) => {
    const n = (m.get(k) || 0) + d;
    if (n <= 0) m.delete(k);
    else m.set(k, n);
  };

  const server = http.createServer((req, res) => {
    if (req.url === '/api/health' || req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('ok');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: cfg.maxPayload });

  const reject = (socket, code, text) => {
    socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    socket.destroy();
  };

  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {});
    const url = new URL(req.url, 'http://x');
    const role = url.searchParams.get('role');
    const self = url.searchParams.get('self');
    const peer = url.searchParams.get('peer');
    if ((role !== 'dial' && role !== 'accept') || !ID.test(self || '') || !ID.test(peer || '')) {
      return reject(socket, 400, 'Bad Request');
    }
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    let login = null;
    if (m) {
      try {
        login = await verify(m[1]);
      } catch {
        login = null;
      }
    }
    if (!login) return reject(socket, 401, 'Unauthorized');

    const key = `${login}|${self < peer ? self : peer}|${self < peer ? peer : self}`;
    if ((livePerKey.get(key) || 0) >= cfg.maxPerPair) return reject(socket, 429, 'Too Many Requests');
    if ((waitingByLogin.get(login) || 0) >= cfg.maxWaitingPerLogin) {
      return reject(socket, 429, 'Too Many Requests');
    }
    wss.handleUpgrade(req, socket, head, (ws) => attach(ws, login, key, role));
  });

  function attach(ws, login, key, role) {
    bump(livePerKey, key, 1);
    ws.on('close', () => bump(livePerKey, key, -1));
    ws.on('error', () => {});

    const slot = waiting.get(key) || { dial: null, accept: [] };
    const other = role === 'dial' ? slot.accept.shift() : slot.dial;
    if (other) {
      if (role === 'accept') slot.dial = null; // the waiting dial was taken
      bump(waitingByLogin, login, -1);
      clearTimeout(other.timer);
      other.off('close', other.leaveFn);
      other.off('message', other.strayFn);
      if (!slot.dial && slot.accept.length === 0) waiting.delete(key);
      else waiting.set(key, slot);
      pair(ws, other);
      return;
    }

    // wait for a partner
    if (role === 'dial') {
      if (slot.dial) {
        const old = slot.dial;
        slot.dial = null;
        bump(waitingByLogin, login, -1);
        clearTimeout(old.timer);
        old.off('close', old.leaveFn);
        old.close(4409, 'replaced');
      }
      slot.dial = ws;
    } else {
      slot.accept.push(ws);
    }
    waiting.set(key, slot);
    bump(waitingByLogin, login, 1);

    const leave = () => {
      clearTimeout(timer);
      const s = waiting.get(key);
      if (!s) return false;
      let removed = false;
      if (s.dial === ws) {
        s.dial = null;
        removed = true;
      } else {
        const i = s.accept.indexOf(ws);
        if (i >= 0) {
          s.accept.splice(i, 1);
          removed = true;
        }
      }
      if (removed) bump(waitingByLogin, login, -1);
      if (!s.dial && s.accept.length === 0) waiting.delete(key);
      return removed;
    };
    const timer = (ws.timer = setTimeout(() => {
      if (leave()) ws.close(4408, 'no partner');
    }, cfg.waitMs));
    ws.leaveFn = leave;
    ws.strayFn = () => ws.close(1008, 'unexpected data'); // waiting sockets must not send
    ws.on('close', ws.leaveFn);
    ws.on('message', ws.strayFn);
  }

  function pair(a, b) {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ]) {
      from.on('message', (data, isBinary) => {
        if (to.readyState === 1) to.send(data, { binary: isBinary });
      });
      from.on('close', () => {
        if (to.readyState === 1 || to.readyState === 0) to.close(1000, 'peer closed');
      });
    }
    a.send('paired');
    b.send('paired');
  }

  server.relayClose = () => {
    for (const c of wss.clients) c.terminate();
    wss.close();
  };
  return server;
}
