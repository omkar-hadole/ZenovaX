// Run from the project root with: node backend/local/start.js [private IPv4]
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const createLocalChatGPT = require('./chatgpt');

if (process.env.AWS_EXECUTION_ENV || process.env.NODE_ENV === 'production') {
  throw new Error('This launcher is only for local development.');
}
const addresses = Object.values(os.networkInterfaces()).flat()
  .filter(item => item.family === 'IPv4' && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(item.address))
  .map(item => item.address);
const ip = process.argv[2] || addresses[0];
if (!addresses.includes(ip)) throw new Error('Select a private Wi-Fi address on this computer.');
const desktop = 'http://localhost:5173';
const mobile = 'https://' + ip + ':5443';
const frontend = path.resolve(__dirname, '../../frontend');
const directory = path.join(os.homedir(), 'Library', 'Application Support', 'ZenovaX-local');
const assets = path.join(directory, 'site');
fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
const key = path.join(directory, ip + '.key');
const cert = path.join(directory, ip + '.crt');
if (!fs.existsSync(key) || !fs.existsSync(cert)) {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '90',
    '-keyout', key, '-out', cert, '-subj', '/CN=' + ip, '-addext', 'subjectAltName=IP:' + ip],
  { stdio: 'ignore' });
}
execFileSync('npm', ['run', 'build', '--', '--outDir', assets, '--emptyOutDir'], {
  cwd: frontend, stdio: 'inherit',
  env: { ...process.env, VITE_API_URL: '/api', VITE_SENTRY_DSN: '', VITE_LOCAL_CHATGPT: 'true' },
});
process.env.ALLOWED_ORIGINS = mobile;
process.env.NODE_ENV = 'development';
const api = require('../server');
api.locals.localChatGPT = createLocalChatGPT(path.join(directory, 'links'), require('../config').jwtSecret);

function site(origin) {
  const app = express();
  app.use((req, res, next) => {
    if (req.get('host') !== new URL(origin).host || (req.get('origin') && req.get('origin') !== origin)) {
      return res.sendStatus(403);
    }
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/health') return api(req, res);
    next();
  });
  app.use(express.static(assets));
  app.get('/{*path}', (req, res) => res.sendFile(path.join(assets, 'index.html')));
  return app;
}

site(desktop).listen(5173, '127.0.0.1', () => console.log('Desktop:', desktop));
https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, site(mobile))
  .listen(5443, ip, () => console.log('Phone:', mobile));
