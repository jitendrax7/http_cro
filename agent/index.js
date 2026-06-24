// agent/index.js — Main agent entry point
'use strict';

const path = require('path');
const fs   = require('fs');
const os   = require('os');

// ─── Config loader ────────────────────────────────────────────────────────────
const CONFIG_PATHS = [
  path.join('C:\\ProgramData\\cro', 'config.json'),
  path.join(process.env.ALLUSERSPROFILE || 'C:\\ProgramData', 'cro', 'config.json'),
  path.join(os.homedir(), '.http-monitor', 'config.json'),
  path.join(__dirname, 'config.json')
];

function loadConfig() {
  for (const cfgPath of CONFIG_PATHS) {
    if (fs.existsSync(cfgPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        console.log(`[Agent] Config loaded from: ${cfgPath}`);
        return cfg;
      } catch (err) {
        console.warn(`[Agent] Could not parse config at ${cfgPath}:`, err.message);
      }
    }
  }
  console.warn('[Agent] No config found, using development defaults.');
  return {
    username:  'dev',
    token:     'dev-token',
    serverUrl: 'http://localhost:4000',
    proxyPort: 8877
  };
}

const config = loadConfig();

const { startProxy, setDomainSource, setSystemProxy, clearSystemProxy, installCACert, CERT_DIR } = require('./capture');
const { EventSender }  = require('./sender');
const domainCache      = require('./domainCache');

const PROXY_PORT = config.proxyPort  || 8877;
const SERVER_URL = config.serverUrl  || 'http://localhost:4000';
const TOKEN      = config.token;
const USERNAME   = config.username;

// Silent in production (no banner/popup)
if (process.env.NODE_ENV !== 'production') {
  console.log(`\n  ┌───────────────────────────────────────────────────────┐`);
  console.log(`  │    cro v3.0.0                                         │`);
  console.log(`  │    User:   ${USERNAME.padEnd(44)}│`);
  console.log(`  │    Server: ${SERVER_URL.padEnd(44)}│`);
  console.log(`  │    Proxy:  127.0.0.1:${String(PROXY_PORT).padEnd(40)}│`);
  console.log(`  └───────────────────────────────────────────────────────┘\n`);
}

async function main() {
  // ── 1. Start event sender ──────────────────────────────────────────────────
  const sender = new EventSender({ serverUrl: SERVER_URL, token: TOKEN, username: USERNAME });
  sender.start();

  // ── 2. Initialize domain cache (fetch from server, use disk cache if fresh) ─
  await domainCache.start(SERVER_URL, TOKEN);

  // ── 3. Tell capture.js how to get the live allowed-domain list ─────────────
  setDomainSource(() => domainCache.getAllowedDomains());

  // ── 4. Start MITM proxy ────────────────────────────────────────────────────
  startProxy(PROXY_PORT, (event) => {
    // Skip traffic to our own server (avoid feedback loop)
    const serverHost = SERVER_URL.replace(/https?:\/\//, '').split(':')[0];
    if (event.host && (event.host.includes(serverHost) ||
                       event.host.includes('127.0.0.1') ||
                       event.host.includes('localhost'))) return;

    sender.push(event);
  });

  // ── 5. Set system proxy (installer already set this, re-apply on start) ────
  setTimeout(() => {
    setSystemProxy(PROXY_PORT);
  }, 2000);

  // ── 6. Install CA cert if not already trusted ──────────────────────────────
  const CA_CERT_PATH = path.join(CERT_DIR, 'certs', 'ca.pem');
  function tryCertInstall() {
    if (fs.existsSync(CA_CERT_PATH)) {
      try { installCACert(CA_CERT_PATH); } catch (_) {}
    } else {
      setTimeout(tryCertInstall, 10000);
    }
  }
  setTimeout(tryCertInstall, 5000);

  // ── 7. Periodic stats log ──────────────────────────────────────────────────
  setInterval(() => {
    const s = sender.getStats();
    const d = domainCache.getAllowedDomains();
    console.log(`[Agent] sent:${s.sent} failed:${s.failed} queued:${s.buffered} | allowed domains:${d.length}`);
  }, 120000); // every 2 minutes

  // ── 8. Keep process alive (needed for Windows SCM) ─────────────────────────
  setInterval(() => {}, 30000);

  // ── 9. Graceful shutdown ───────────────────────────────────────────────────
  async function shutdown(sig) {
    console.log(`[Agent] ${sig} — shutting down...`);
    domainCache.stop();
    clearSystemProxy();
    await sender.stop();
    process.exit(0);
  }
  process.on('SIGINT',   () => shutdown('SIGINT'));
  process.on('SIGTERM',  () => shutdown('SIGTERM'));
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
  process.on('uncaughtException',  err => console.error('[Agent] Uncaught:', err.message));
  process.on('unhandledRejection', r   => console.error('[Agent] Rejection:', r));
}

main().catch(err => {
  console.error('[Agent] Fatal:', err.message);
  process.exit(1);
});
