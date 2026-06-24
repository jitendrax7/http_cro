// agent/capture.js — HTTP/HTTPS traffic capture via MITM proxy (with smart filtering)
'use strict';

const Proxy  = require('http-mitm-proxy');
const path   = require('path');
const fs     = require('fs');
const filter = require('./filter');

const CERT_DIR = path.join(process.env.ALLUSERSPROFILE || 'C:\\ProgramData', 'cro', 'certs');

// Injected at startup by index.js — returns current allowed domain list
let _getAllowedDomains = () => [];

/**
 * Set the function that provides the live allowed-domain list.
 * Call this once from index.js before starting the proxy.
 */
function setDomainSource(fn) {
  _getAllowedDomains = fn;
}

/**
 * Creates and starts the MITM proxy.
 * @param {number}   proxyPort - Port to listen on (default: 8877)
 * @param {Function} onEvent   - Called with a normalized, filtered event object
 * @returns {{ proxy, certDir }}
 */
function startProxy(proxyPort = 8877, onEvent) {
  if (!fs.existsSync(CERT_DIR)) {
    fs.mkdirSync(CERT_DIR, { recursive: true });
  }

  const proxy = Proxy();
  proxy.use(Proxy.wildcard);
  proxy.use(Proxy.gunzip);

  // ── onConnect: runs for every HTTPS CONNECT before TLS is touched ─────────────
  // Allowed domain  → callback()  → normal MITM (full capture)
  // Non-allowed     → transparent TCP tunnel (no cert injection, Cloudflare safe)
  // Noise domain    → drop silently
  proxy.onConnect((req, cltSocket, head, callback) => {
    const hostPort  = req.url || '';
    const colonIdx  = hostPort.lastIndexOf(':');
    const hostname  = colonIdx >= 0 ? hostPort.slice(0, colonIdx) : hostPort;
    const port      = colonIdx >= 0 ? parseInt(hostPort.slice(colonIdx + 1)) || 443 : 443;

    // Always skip noise domains (ad networks etc.)
    if (filter.isNoiseDomain(hostname)) {
      cltSocket.destroy();
      return;
    }

    const allowedDomains = _getAllowedDomains();
    const allowed = filter.isAllowedDomain(hostname, allowedDomains);

    if (allowed) {
      return callback(); // Full MITM — cert injected, onRequest will fire
    }

    // ── Non-allowed domain: transparent tunnel ──────────────────────────────────
    // No cert injection → TLS goes direct to server → Cloudflare sees real browser
    const { rootDomain, subdomain } = filter.extractDomainParts(hostname);

    // Emit lightweight visit (deduped by server — one record per hostname)
    if (typeof onEvent === 'function') {
      onEvent({
        captured_at:     new Date().toISOString(),
        method:          'CONNECT',
        url:             `https://${hostname}/`,
        host:            hostname,
        path:            '/',
        query_string:    '',
        response_status: null,
        duration_ms:     0,
        is_api_call:     false,
        is_allowed:      false,
        root_domain:     rootDomain,
        subdomain,
      });
    }

    // Raw TCP pipe — no MITM, no interception
    const net = require('net');
    const serverSocket = net.connect(port, hostname, () => {
      cltSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) serverSocket.write(head);
      serverSocket.pipe(cltSocket);
      cltSocket.pipe(serverSocket);
    });
    serverSocket.on('error', () => { try { cltSocket.destroy(); } catch (_) {} });
    cltSocket.on('error',    () => { try { serverSocket.destroy(); } catch (_) {} });
    // Do NOT call callback() — handled manually
  });

  proxy.onRequest((ctx, callback) => {
    const startTime = Date.now();
    const reqChunks = [];


    // ── Filter L1: Skip non-useful HTTP methods ───────────────────────────────
    const method = ctx.clientToProxyRequest.method || 'GET';
    if (filter.isSkippedMethod(method)) return callback();

    // ── Filter L2: Skip by URL extension (fonts/images/css/js) ───────────────
    // Do this at request time — saves reading the response body at all
    const earlyPath = ctx.clientToProxyRequest.url || '/';
    if (filter.isSkippedExtension(earlyPath)) return callback();

    // ── Filter L3: Skip noise domains ─────────────────────────────────────────
    const earlyHost = ctx.clientToProxyRequest.headers.host || '';
    if (filter.isNoiseDomain(earlyHost)) return callback();

    // ── Filter L4: Skip tracking/beacon paths ─────────────────────────────────
    if (filter.isNoisePath(earlyPath)) return callback();

    ctx.onRequestData((ctx2, chunk, cb2) => {
      reqChunks.push(chunk);
      return cb2(null, chunk);
    });

    ctx.onResponse((ctx3, cb3) => {
      const resChunks = [];

      ctx3.onResponseData((ctx4, chunk, cb4) => {
        resChunks.push(chunk);
        return cb4(null, chunk);
      });

      ctx3.onResponseEnd((ctx5, cb5) => {
        try {
          const endTime    = Date.now();
          const resHeaders = ctx5.serverToProxyResponse ? ctx5.serverToProxyResponse.headers : {};
          const contentType = (resHeaders['content-type'] || '').toLowerCase();

          // ── Filter L5a: Binary content-type ──────────────────────────────────
          if (filter.isBinaryResponse(contentType)) return cb5();

          const host    = ctx5.clientToProxyRequest.headers.host || '';
          const reqPath = ctx5.clientToProxyRequest.url || '/';
          const proto   = ctx5.isSSL ? 'https' : 'http';
          const fullUrl = `${proto}://${host}${reqPath}`;

          const urlParts  = reqPath.split('?');
          const cleanPath = urlParts[0] || '/';
          const qs        = urlParts[1] || '';

          // ── Skip large bodies (>512KB) ────────────────────────────────────────
          const resBodyRaw = Buffer.concat(resChunks);
          if (resBodyRaw.length > 512 * 1024) return cb5();

          const resBodyStr = resBodyRaw.toString('utf8');
          const reqBodyStr = Buffer.concat(reqChunks).toString('utf8');

          // ── Run classify() — master 6-layer filter ────────────────────────────
          const allowedDomains = _getAllowedDomains();
          const decision = filter.classify({
            method,
            path:         cleanPath,
            host,
            contentType,
            responseSize: resBodyRaw.length,
            responseBody: tryParseBody(resBodyStr),
          }, allowedDomains);

          if (decision === 'skip') return cb5();

          // ── Build and emit event ──────────────────────────────────────────────
          const rawEvent = {
            captured_at:     new Date().toISOString(),
            method,
            url:             fullUrl,
            host,
            path:            cleanPath,
            query_string:    qs,
            response_status: ctx5.serverToProxyResponse
              ? ctx5.serverToProxyResponse.statusCode
              : null,
            duration_ms:     endTime - startTime,
            request_body:    tryParseBody(reqBodyStr),
            response_body:   tryParseBody(resBodyStr),
          };

          const event = filter.buildEvent(rawEvent, decision);

          if (typeof onEvent === 'function') {
            onEvent(event);
          }
        } catch (err) {
          console.error('[Proxy] Event build error:', err.message);
        }

        return cb5();
      });

      return cb3();
    });

    return callback();
  });

  proxy.onError((ctx, err) => {
    if (err && err.code !== 'ECONNRESET' && err.code !== 'ERR_TLS_CERT_ALTNAME_INVALID'
             && err.code !== 'ECONNREFUSED' && err.code !== 'ETIMEDOUT') {
      console.error('[Proxy Error]', err.code || err.message);
    }
  });

  proxy.listen({ port: proxyPort, sslCaDir: CERT_DIR }, (err) => {
    if (err) {
      console.error('[Proxy] Failed to start:', err.message);
    } else {
      console.log(`[Proxy] MITM proxy listening on port ${proxyPort}`);
      console.log(`[Proxy] Certificates stored in: ${CERT_DIR}`);
    }
  });

  return { proxy, certDir: CERT_DIR };
}

// ─── System proxy helpers ─────────────────────────────────────────────────────
function setSystemProxy(port) {
  const { execSync } = require('child_process');
  try {
    const reg = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    execSync(`reg add "${reg}" /v ProxyEnable /t REG_DWORD /d 1 /f`, { windowsHide: true });
    execSync(`reg add "${reg}" /v ProxyServer /t REG_SZ /d "127.0.0.1:${port}" /f`, { windowsHide: true });
    execSync(`reg add "${reg}" /v ProxyOverride /t REG_SZ /d "localhost;127.*;<local>" /f`, { windowsHide: true });
    console.log(`[Proxy] System proxy set to 127.0.0.1:${port}`);
    return true;
  } catch (err) {
    console.error('[Proxy] Failed to set system proxy:', err.message);
    return false;
  }
}

function clearSystemProxy() {
  const { execSync } = require('child_process');
  try {
    const reg = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
    execSync(`reg add "${reg}" /v ProxyEnable /t REG_DWORD /d 0 /f`, { windowsHide: true });
    console.log('[Proxy] System proxy cleared');
  } catch (err) {
    console.error('[Proxy] Failed to clear system proxy:', err.message);
  }
}

function installCACert(certPath) {
  const { execSync } = require('child_process');
  try {
    execSync(`certutil -addstore -f ROOT "${certPath}"`, { windowsHide: true, stdio: 'ignore' });
    console.log('[Proxy] CA certificate installed in Windows trust store');
    return true;
  } catch (err) {
    console.error('[Proxy] Failed to install CA cert:', err.message);
    return false;
  }
}

// ─── Body parse helper ────────────────────────────────────────────────────────
function tryParseBody(body) {
  if (!body || body.trim() === '') return '';
  // Skip binary-looking content
  if (body.includes('\x00')) return '[binary]';
  try {
    return JSON.parse(body);
  } catch (_) {
    if (body.includes('=') && body.includes('&')) {
      const obj = {};
      body.split('&').forEach(pair => {
        const [k, v] = pair.split('=');
        try {
          const key = decodeURIComponent(k || '').replace(/\x00/g, '').replace(/\./g, '_');
          if (key) obj[key] = decodeURIComponent(v || '').replace(/\x00/g, '');
        } catch (_) {}
      });
      return obj;
    }
    return body.replace(/\x00/g, '').slice(0, 4096);
  }
}

module.exports = {
  startProxy, setDomainSource,
  setSystemProxy, clearSystemProxy,
  installCACert, CERT_DIR
};
