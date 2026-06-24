// agent/domainCache.js — Fetches and caches the user's allowed domain list from server
'use strict';

const fs   = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const CACHE_FILE     = path.join('C:\\ProgramData\\cro', 'allowed-domains.json');
const REFRESH_MS     = 2 * 60 * 60 * 1000; // 2 hours
const RETRY_MS       = 5 * 60 * 1000;       // retry after 5 min if fetch fails

let _domains        = [];         // in-memory cache
let _lastFetched    = 0;          // epoch ms of last successful fetch
let _refreshTimer   = null;

/**
 * Returns the current cached list of allowed domains (array of strings).
 * Safe to call synchronously at any time.
 */
function getAllowedDomains() {
  return _domains;
}

/**
 * Load cache from disk into memory.
 */
function loadFromDisk() {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const raw  = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
      _domains     = Array.isArray(raw.domains)     ? raw.domains     : [];
      _lastFetched = typeof raw.lastFetched === 'number' ? raw.lastFetched : 0;
    }
  } catch (_) {
    _domains     = [];
    _lastFetched = 0;
  }
}

/**
 * Save current cache to disk.
 */
function saveToDisk() {
  try {
    const dir = path.dirname(CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify({
      domains:     _domains,
      lastFetched: _lastFetched
    }, null, 2), 'utf8');
  } catch (_) {}
}

/**
 * Fetch allowed domains from server.
 * Returns array of domain strings on success, null on failure.
 */
function fetchFromServer(serverUrl, token) {
  return new Promise((resolve) => {
    const url    = `${serverUrl}/api/domains/list`;
    const parsed = new URL(url);
    const mod    = parsed.protocol === 'https:' ? https : http;

    const opts = {
      hostname: parsed.hostname,
      port:     parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path:     parsed.pathname,
      method:   'GET',
      headers:  { 'x-api-token': token },
      timeout:  10000
    };

    const req = mod.request(opts, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          if (Array.isArray(json.domains)) {
            resolve(json.domains);
          } else {
            resolve(null);
          }
        } catch (_) {
          resolve(null);
        }
      });
    });
    req.on('error',   () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
    req.end();
  });
}

/**
 * Refresh the cache if it is stale (older than REFRESH_MS).
 * Called on startup and then on a recurring timer.
 */
async function refreshIfStale(serverUrl, token) {
  const now    = Date.now();
  const stale  = (now - _lastFetched) >= REFRESH_MS;

  if (!stale) {
    console.log(`[DomainCache] Cache fresh (${_domains.length} domains, last fetched ${Math.round((now - _lastFetched) / 60000)}m ago)`);
    return;
  }

  console.log('[DomainCache] Fetching allowed domains from server...');
  const result = await fetchFromServer(serverUrl, token);

  if (result !== null) {
    _domains     = result;
    _lastFetched = Date.now();
    saveToDisk();
    console.log(`[DomainCache] Updated — ${_domains.length} allowed domain(s): ${_domains.join(', ') || '(none)'}`);
  } else {
    console.warn('[DomainCache] Fetch failed — using cached list');
  }
}

/**
 * Start recurring refresh timer (every 2 hours).
 * Also sets up an immediate refresh on startup if stale.
 */
async function start(serverUrl, token) {
  loadFromDisk();
  await refreshIfStale(serverUrl, token);

  // Schedule periodic refresh every 2 hours
  if (_refreshTimer) clearInterval(_refreshTimer);
  _refreshTimer = setInterval(() => {
    refreshIfStale(serverUrl, token).catch(() => {});
  }, REFRESH_MS);

  // Unref so it doesn't keep the process alive on its own
  if (_refreshTimer.unref) _refreshTimer.unref();
}

/**
 * Stop the refresh timer.
 */
function stop() {
  if (_refreshTimer) { clearInterval(_refreshTimer); _refreshTimer = null; }
}

module.exports = { start, stop, getAllowedDomains, refreshIfStale };
