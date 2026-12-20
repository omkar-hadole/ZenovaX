const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const serverless = require('serverless-http');

process.env.JWT_SECRET = 'isolated-test-secret';
const config = require('../config');
const auth = require('../controllers/authController');
const service = require('../services/authService');
const app = express();
app.use(express.json(), require('cookie-parser')());
app.post('/login', auth.login);
app.get('/csrf', auth.getCsrfToken);
app.post('/logout', auth.logout);
const handler = serverless(app);

async function request(t, path, cookies = [], env = 'production') {
    t.mock.method(service, 'login', async () => ({
        user: { id: 'test' }, accessToken: 'access', refreshToken: 'refresh',
    }));
    const original = config.nodeEnv;
    config.nodeEnv = env;
    t.after(() => { config.nodeEnv = original; });
    if (env === 'development') {
        const server = app.listen(0, '127.0.0.1');
        await require('node:events').once(server, 'listening');
        t.after(() => server.close());
        const result = await fetch('http://127.0.0.1:' + server.address().port + path, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
        });
        assert.equal(result.status, 200);
        return result.headers.getSetCookie();
    }
    const response = await handler({
        version: '2.0', rawPath: path, rawQueryString: '', cookies,
        requestContext: { http: { method: path === '/csrf' ? 'GET' : 'POST', sourceIp: '127.0.0.1' } },
        headers: { 'content-type': 'application/json' }, body: '{}',
    }, {});
    assert.equal(response.statusCode, 200);
    return response.cookies.length ? response.cookies : [response.headers['set-cookie']];
}

test('hosted login sends all three partitioned cookies through API Gateway', async t => {
    const cookies = await request(t, '/login');
    assert.equal(cookies.length, 3);
    for (const name of ['token', 'refreshToken', 'csrfToken']) {
        const cookie = cookies.find(value => value.startsWith(name + '='));
        assert.match(cookie, /; Secure/);
        assert.match(cookie, /; SameSite=None/);
        assert.match(cookie, /; Partitioned/);
        assert.equal(cookie.includes('HttpOnly'), name !== 'csrfToken');
        assert.ok(cookie.includes(name === 'token' ? 'Max-Age=900;' : 'Max-Age=604800;'));
    }
});

test('login replaces legacy cookies before writing partitioned cookies', async t => {
    const cookies = await request(t, '/login', ['token=legacy']);
    assert.match(cookies[0], /^token=; .*1970/);
    assert.doesNotMatch(cookies[0], /Partitioned/);
    assert.match(cookies[1], /^token=access; .*Partitioned/);
});

test('CSRF bootstrap uses the same partition as login', async t => {
    const [cookie] = await request(t, '/csrf');
    assert.match(cookie, /^csrfToken=.+; .*Partitioned/);
});

test('logout expires both legacy and partitioned cookies', async t => {
    const cookies = await request(t, '/logout');
    for (const name of ['token', 'refreshToken', 'csrfToken']) {
        const expired = cookies.filter(c => c.startsWith(name + '=;') && c.includes('1970'));
        assert.deepEqual(expired.map(c => c.includes('Partitioned')), [false, true]);
    }
});

test('local HTTP login still works without Secure or Partitioned', async t => {
    const cookies = await request(t, '/login', [], 'development');
    assert.equal(cookies.length, 3);
    for (const cookie of cookies) {
        assert.match(cookie, /SameSite=Lax/);
        assert.doesNotMatch(cookie, /Partitioned|Secure/);
    }
});
