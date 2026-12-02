// wboard-api: zero-dependency Node HTTP service backing WBoard cloud sync.
//
// Auth model: password login. All devices that know the password share one
// data space derived from it (sha256 prefix), so switching the password
// switches to a fresh space. Login returns a random bearer token; tokens live
// in memory only, so a service restart just forces clients to re-login
// silently with their stored password.
//
// Routes (behind the nginx /api/ reverse proxy, same origin):
//   POST /api/auth/login     { password }        -> { token, expiresAt }
//   POST /api/auth/logout    (Bearer token)      -> ends the session
//   GET  /api/sync?since=N   (Bearer token)      -> incremental pull
//   POST /api/sync           (Bearer token)      -> merge push

import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';

import * as store from './store.mjs';

const PORT = Number(process.env.PORT) || 8787;
const MAX_BODY_BYTES = 64 * 1024 * 1024; // boards embed base64 images
const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;

const SYNC_PASSWORD = process.env.WBOARD_SYNC_PASSWORD;
if (!SYNC_PASSWORD || SYNC_PASSWORD.length < 4) {
  console.error(
    '[wboard-api] WBOARD_SYNC_PASSWORD is missing or too short (min 4 chars). Refusing to start.'
  );
  process.exit(1);
}

// The data space is derived from the password itself: changing the password
// starts a fresh space instead of silently mixing old and new credentials.
const SPACE_CODE = crypto
  .createHash('sha256')
  .update(SYNC_PASSWORD)
  .digest('hex')
  .slice(0, 16)
  .toUpperCase();

const sessions = new Map(); // token -> { spaceCode, expiresAt }

setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions) {
    if (session.expiresAt < now) sessions.delete(token);
  }
}, 60 * 60_000).unref();

/* ---------- per-IP rate limiting ---------- */

const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 240;
const rateHits = new Map(); // ip -> { count, start }

setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateHits) {
    if (now - entry.start > RATE_WINDOW_MS * 2) rateHits.delete(ip);
  }
}, RATE_WINDOW_MS).unref();

function allowRequest(ip) {
  const now = Date.now();
  const entry = rateHits.get(ip);
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    rateHits.set(ip, { count: 1, start: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= RATE_MAX;
}

/* ---------- login throttling (password brute-force guard) ---------- */

const LOGIN_WINDOW_MS = 10 * 60_000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map(); // ip -> { count, start }

function loginAllowed(ip) {
  const entry = loginFailures.get(ip);
  if (!entry) return true;
  if (Date.now() - entry.start > LOGIN_WINDOW_MS) {
    loginFailures.delete(ip);
    return true;
  }
  return entry.count < LOGIN_MAX_FAILURES;
}

function recordLoginFailure(ip) {
  const entry = loginFailures.get(ip);
  if (!entry || Date.now() - entry.start > LOGIN_WINDOW_MS) {
    loginFailures.set(ip, { count: 1, start: Date.now() });
    return;
  }
  entry.count += 1;
}

/* ---------- helpers ---------- */

// Constant-time comparison so attackers cannot bisect the password by timing.
function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA); // burn a comparison for timing uniformity
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function sendJson(req, res, status, obj) {
  let payload = Buffer.from(JSON.stringify(obj));
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': payload.length,
    'Cache-Control': 'no-store',
  };
  if (payload.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    payload = zlib.gzipSync(payload);
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = payload.length;
  }
  res.writeHead(status, headers);
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJsonBody(req, res) {
  const raw = await readBody(req);
  try {
    return JSON.parse(raw);
  } catch {
    sendJson(req, res, 400, { ok: false, error: 'Invalid JSON body' });
    return null;
  }
}

function bearerToken(req) {
  const header = String(req.headers['authorization'] || '');
  const match = header.match(/^Bearer\s+([0-9a-fA-F]{16,128})$/);
  return match ? match[1].toLowerCase() : null;
}

function authenticate(req) {
  const token = bearerToken(req);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
}

/* ---------- server ---------- */

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const ip = req.socket.remoteAddress || 'unknown';

    if (!allowRequest(ip)) {
      return sendJson(req, res, 429, { ok: false, error: 'Too many requests' });
    }

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(req, res, 200, { ok: true, service: 'wboard-api', version: 3 });
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      if (!loginAllowed(ip)) {
        return sendJson(req, res, 429, {
          ok: false,
          error: '登录尝试过于频繁，请稍后再试',
        });
      }
      const payload = await readJsonBody(req, res);
      if (payload === null) return;
      const password =
        payload && typeof payload === 'object' && typeof payload.password === 'string'
          ? payload.password
          : '';
      if (!safeEqual(password, SYNC_PASSWORD)) {
        recordLoginFailure(ip);
        return sendJson(req, res, 401, { ok: false, error: '口令错误' });
      }
      loginFailures.delete(ip);
      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = Date.now() + SESSION_TTL_MS;
      sessions.set(token, { spaceCode: SPACE_CODE, expiresAt });
      return sendJson(req, res, 200, { ok: true, token, expiresAt });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      const token = bearerToken(req);
      if (token) sessions.delete(token);
      return sendJson(req, res, 200, { ok: true });
    }

    if (pathname === '/api/sync') {
      const session = authenticate(req);
      if (!session) {
        return sendJson(req, res, 401, { ok: false, error: 'Unauthorized' });
      }

      if (req.method === 'GET') {
        const sinceParam = url.searchParams.get('since');
        const since = sinceParam == null ? 0 : Number(sinceParam);
        const result = await store.pull(session.spaceCode, since);
        return sendJson(req, res, 200, { ok: true, ...result });
      }

      if (req.method === 'POST') {
        const payload = await readJsonBody(req, res);
        if (payload === null) return;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
          return sendJson(req, res, 400, { ok: false, error: 'Invalid payload' });
        }
        const result = await store.push(session.spaceCode, payload);
        return sendJson(req, res, 200, { ok: true, ...result });
      }

      return sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
    }

    return sendJson(req, res, 404, { ok: false, error: 'Not found' });
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 500;
    const message = err instanceof Error ? err.message : 'Internal error';
    if (status >= 500) console.error('[wboard-api]', err);
    if (!res.headersSent) {
      sendJson(req, res, status, { ok: false, error: message });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, () => {
  console.log(`[wboard-api] listening on :${PORT}, data dir: ${store.dataDir()}`);
});
