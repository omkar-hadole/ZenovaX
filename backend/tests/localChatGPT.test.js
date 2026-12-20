const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { SignJWT } = require('jose');
const createRouter = require('../local/chatgpt');
const csrf = require('../middleware/csrf');

process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
const { protect, requireProfileComplete } = require('../middleware/auth');
const desktop = 'http://localhost:5173';
const phone = 'https://192.168.0.5:5443';
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'zen-link-test-'));
const secret = crypto.randomBytes(32);
const link = '/chatgpt-link';
const chat = '/ask-ai-chatgpt';
const session = { accountId: 'workspace', accessToken: 'example-access', refreshToken: 'example-refresh' };
const originalFetch = global.fetch;
let server, router, record, complete, tokenCalls;

function reload() {
  router = createRouter(directory, secret);
}

before(async () => {
  const app = express();
  app.use(express.json(), require('cookie-parser')(), csrf);
  app.use((req, res, next) => {
    req.prisma = {
      refreshToken: { findUnique: async () => record },
      user: { findUnique: async () => ({ isProfileComplete: complete }) },
    };
    next();
  });
  app.use(protect, requireProfileComplete, (req, res, next) => router(req, res, next));
  app.post([chat, '/ask-code-debugger', '/generate-question'], (req, res) => {
    res.json({ valid: req.chatgptHeaders.authorization === 'Bearer example-access' });
  });
  app.use((_err, req, res, _next) => res.sendStatus(500));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
});

beforeEach(() => {
  for (const file of fs.readdirSync(directory)) fs.unlinkSync(path.join(directory, file));
  reload();
  complete = true;
  record = { userId: 'alice', revoked: false, expiresAt: new Date(Date.now() + 60000) };
  tokenCalls = 0;
  global.fetch = async () => { throw new Error('Unexpected external request'); };
});

after(() => {
  global.fetch = originalFetch;
  server.close();
  fs.rmSync(directory, { recursive: true });
});

async function request(route, method = 'GET', options = {}) {
  const { id = 'alice', origin = desktop, body, csrfHeader = 'match', refresh = true } = options;
  const token = await new SignJWT({ userId: id, role: 'LEARNER' }).setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(options.expired ? 1 : '5m').sign(Buffer.from(process.env.JWT_SECRET));
  const cookies = ['csrfToken=match'];
  if (!options.anonymous) cookies.push('token=' + token);
  if (refresh) cookies.push('refreshToken=fixture');
  return originalFetch('http://127.0.0.1:' + server.address().port + route, {
    method, headers: { cookie: cookies.join('; '), origin, 'x-csrf-token': csrfHeader, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function connect(fields = {}, options = {}) {
  return request(link, 'POST', { body: { userId: 'alice', session: { ...session, ...fields } }, ...options });
}

function mockRefresh(accountId) {
  global.fetch = async () => {
    tokenCalls++;
    const claims = Buffer.from(JSON.stringify({ chatgpt_account_id: accountId })).toString('base64url');
    return Response.json({ access_token: session.accessToken, id_token: 'x.' + claims + '.x', expires_in: 3600, refresh_token: 'rotated' });
  };
}

test('anonymous requests require login', async () => {
  assert.equal((await request(link, 'GET', { anonymous: true })).status, 401);
});
test('expired ZenovaX access cookie is rejected', async () => {
  assert.equal((await request(link, 'GET', { expired: true })).status, 401);
});
test('profile completion is enforced', async () => {
  complete = false;
  assert.equal((await connect()).status, 403);
});
test('missing session record is rejected', async () => {
  record = null;
  assert.equal((await connect()).status, 401);
});
test('revoked session is rejected', async () => {
  record.revoked = true;
  assert.equal((await connect()).status, 401);
});
test('expired refresh session is rejected', async () => {
  record.expiresAt = new Date(0);
  assert.equal((await connect()).status, 401);
});
test('session must belong to the authenticated account', async () => {
  record.userId = 'bob';
  assert.equal((await connect()).status, 401);
});
test('missing refresh cookie is rejected', async () => {
  assert.equal((await connect({}, { refresh: false })).status, 401);
});
test('link requires matching CSRF token', async () => {
  assert.equal((await connect({}, { csrfHeader: 'wrong' })).status, 403);
});
test('disconnect requires matching CSRF token', async () => {
  await connect();
  assert.equal((await request(link, 'DELETE', { csrfHeader: '' })).status, 403);
  assert.deepEqual(await (await request(link)).json(), { connected: true });
});
test('only desktop can link', async () => {
  assert.equal((await connect({}, { origin: phone })).status, 403);
});
test('reject a callback for a different user', async () => {
  assert.equal((await connect({}, { body: { userId: 'bob', session } })).status, 400);
});
for (const [name, fields] of Object.entries({
  'missing access token': { accessToken: '' }, 'blank refresh token': { refreshToken: ' ' },
  'missing account': { accountId: null }, 'invalid header characters': { accountId: 'broken\nvalue' },
  'invalid expiry': { expiresAt: 'invalid' }, 'invalid refresh timestamp': { lastRefresh: 'invalid' },
  'non-boolean region flag': { isFedRamp: 'false' },
})) {
  test('reject ' + name, async () => assert.equal((await connect(fields)).status, 400));
}
test('link status only returns a boolean and cannot be cached', async () => {
  await connect();
  const response = await request(link);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { connected: true });
});
test('encrypted file persists across restart with private permissions', async () => {
  await connect();
  const file = path.join(directory, fs.readdirSync(directory)[0]);
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  for (const value of Object.values(session)) assert(!fs.readFileSync(file).includes(value));
  reload();
  assert.deepEqual(await (await request(link)).json(), { connected: true });
});
test('another account cannot use or disconnect the original link', async () => {
  await connect();
  record.userId = 'bob';
  assert.equal((await request(chat, 'POST', { id: 'bob' })).status, 409);
  await request(link, 'DELETE', { id: 'bob' });
  record.userId = 'alice';
  assert.deepEqual(await (await request(link)).json(), { connected: true });
});
for (const route of [chat, '/ask-code-debugger', '/generate-question']) {
  test('same account on mobile uses ' + route, async () => {
    await connect();
    assert.deepEqual(await (await request(route, 'POST', { origin: phone })).json(), { valid: true });
  });
}
test('disconnect is idempotent and prevents further generation', async () => {
  await connect();
  for (let i = 0; i < 2; i++) assert.equal((await request(link, 'DELETE')).status, 200);
  assert.equal((await request(chat, 'POST')).status, 409);
});
test('corrupt ciphertext permits recovery without exposing a session', async () => {
  await connect();
  fs.writeFileSync(path.join(directory, fs.readdirSync(directory)[0]), 'damaged');
  assert.deepEqual(await (await request(link)).json(), { connected: false });
  assert.equal((await request(chat, 'POST')).status, 409);
  assert.equal((await connect()).status, 200);
});
const expired = { expiresAt: new Date(0).toISOString() };
test('concurrent generation refreshes once and persists rotation', async () => {
  await connect(expired);
  mockRefresh('workspace');
  const responses = await Promise.all(Array.from({ length: 5 }, () => request(chat, 'POST')));
  assert(responses.every(r => r.status === 200));
  reload();
  assert.equal((await request(chat, 'POST')).status, 200);
  assert.equal(tokenCalls, 1);
});
test('a transient refresh error permits a retry', async () => {
  await connect(expired);
  assert.equal((await request(chat, 'POST')).status, 503);
  mockRefresh('workspace');
  assert.equal((await request(chat, 'POST')).status, 200);
});
test('a different account returned during refresh is refused', async () => {
  await connect(expired);
  mockRefresh('different');
  assert.equal((await request(chat, 'POST')).status, 409);
  assert.deepEqual(await (await request(link)).json(), { connected: false });
});
test('revoked grant requires reconnection', async () => {
  await connect(expired);
  global.fetch = async () => Response.json({ error: 'invalid_grant' }, { status: 400 });
  assert.equal((await request(chat, 'POST')).status, 409);
  assert.deepEqual(await (await request(link)).json(), { connected: false });
});
