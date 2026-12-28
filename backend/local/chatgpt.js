const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

function validSession(session) {
  const fields = ['accountId', 'accessToken', 'refreshToken'];
  return fields.every(field => typeof session?.[field] === 'string' && /^[!-~]+$/.test(session[field])) &&
    ['expiresAt', 'lastRefresh'].every(field => session[field] === undefined ||
      (typeof session[field] === 'string' && Number.isFinite(Date.parse(session[field])))) &&
    (session.isFedRamp === undefined || typeof session.isFedRamp === 'boolean');
}

async function refreshFetch(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  if (response.status === 400 || response.status === 401) {
    const body = await response.clone().json().catch(() => null);
    if (body?.error === 'invalid_grant' || body?.error?.code === 'invalid_grant') {
      throw new ReconnectRequired();
    }
  }
  return response;
}

class ReconnectRequired extends Error {}

// Single-process local server. Serialize refresh, disconnect and replacement per user.
function createLocalChatGPT(directory, secret) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const key = crypto.hkdfSync('sha256', secret, 'zenovax', 'local-chatgpt-v1', 32);
  const pending = new Map();
  const router = express.Router();

  function storeFor(userId) {
    const id = crypto.createHash('sha256').update(userId).digest();
    const file = path.join(directory, id.toString('hex'));
    return {
      async get() {
        if (!fs.existsSync(file)) return null;
        const data = fs.readFileSync(file);
        try {
          const decrypt = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
          decrypt.setAAD(id);
          decrypt.setAuthTag(data.subarray(12, 28));
          const session = JSON.parse(Buffer.concat([decrypt.update(data.subarray(28)), decrypt.final()]).toString());
          return validSession(session) ? session : null;
        } catch {
          // A damaged file or changed key requires a new link.
          return null;
        }
      },
      async set(session) {
        const nonce = crypto.randomBytes(12);
        const encrypt = crypto.createCipheriv('aes-256-gcm', key, nonce);
        encrypt.setAAD(id);
        const data = Buffer.concat([encrypt.update(JSON.stringify(session)), encrypt.final()]);
        const temp = file + '.tmp';
        fs.writeFileSync(temp, Buffer.concat([nonce, encrypt.getAuthTag(), data]), { mode: 0o600 });
        fs.renameSync(temp, file);
      },
      async clear() {
        fs.rmSync(file, { force: true });
      },
    };
  }

  function withStore(id, operation) {
    const previous = pending.get(id) || Promise.resolve();
    const current = previous.catch(() => {}).then(() => operation(storeFor(id)));
    pending.set(id, current);
    return current.finally(() => {
      if (pending.get(id) === current) pending.delete(id);
    });
  }

  router.use((req, res, next) => {
    if (!req.cookies.token || !req.user?.id || !req.hasActiveSession) {
      return res.status(401).json({ error: 'Sign in to ZenovaX again.' });
    }
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/chatgpt-link', async (req, res) => {
    const connected = await withStore(req.user.id, async store => Boolean(await store.get()));
    res.json({ connected });
  });

  router.post('/chatgpt-link', async (req, res) => {
    if (req.socket.remoteAddress !== '127.0.0.1' || req.get('origin') !== 'http://localhost:5173') {
      return res.status(403).json({ error: 'Connect ChatGPT on this Mac.' });
    }
    const { userId, session } = req.body || {};
    if (userId !== req.user.id || !validSession(session)) {
      return res.status(400).json({ error: 'Please start a fresh ChatGPT sign-in.' });
    }
    await withStore(userId, store => store.set(session));
    res.json({ connected: true });
  });

  router.delete('/chatgpt-link', async (req, res) => {
    await withStore(req.user.id, store => store.clear());
    res.json({ connected: false });
  });

  async function attachChatGPT(req, res, next) {
    const { openaiAuthHeaders } = await import('@openai-oauth/web');
    try {
      req.chatgptHeaders = await withStore(req.user.id, async store => {
        const original = await store.get();
        if (!original) return {};
        try {
          return await openaiAuthHeaders({
            fetch: refreshFetch,
            sessionStore: {
              get: async () => original,
              set: async updated => {
                if (!validSession(updated) || updated.accountId !== original.accountId) {
                  throw new ReconnectRequired();
                }
                await store.set(updated);
              },
            },
          });
        } catch (error) {
          if (!(error instanceof ReconnectRequired)) throw error;
          await store.clear();
          return {};
        }
      });
    } catch {
      return res.status(503).json({ error: 'ChatGPT refresh failed. Retry or reconnect on desktop.' });
    }
    if (!req.chatgptHeaders.authorization) {
      return res.status(409).json({ error: 'Connect ChatGPT on desktop first.' });
    }
    next();
  }
  router.get('/chatgpt-models', attachChatGPT);
  router.post(['/ask-ai-chatgpt', '/ask-code-debugger', '/generate-question'], attachChatGPT);
  return router;
}

module.exports = createLocalChatGPT;
