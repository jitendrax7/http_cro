// agent/filter.js — Multi-layer smart traffic filtering
// Layers: Method → URL extension → Noise domain → Tracking path → Content-type → Size
'use strict';

// ─── Layer 1: HTTP Methods to skip entirely ────────────────────────────────────
const SKIP_METHODS = new Set(['OPTIONS', 'HEAD', 'CONNECT', 'TRACE']);

// ─── Layer 2: URL path extensions — skip by file extension BEFORE content-type ─
// These are ALWAYS noise regardless of content-type header
const SKIP_EXTENSIONS = new Set([
  // Fonts
  'ttf', 'woff', 'woff2', 'eot', 'otf',
  // Images
  'png', 'jpg', 'jpeg', 'gif', 'svg', 'ico', 'webp', 'avif', 'bmp', 'tiff', 'cur',
  // Media
  'mp4', 'mp3', 'webm', 'ogg', 'wav', 'flac', 'm4a', 'm4v', 'mkv', 'avi', 'mov',
  // Style/Script bundles
  'css', 'scss', 'less',
  'js', 'mjs', 'cjs',
  // Source maps / compiled output
  'map', 'br', 'gz',
  // Documents/archives (not API relevant)
  'pdf', 'zip', 'tar', 'rar', '7z', 'exe', 'dmg', 'deb', 'rpm',
  // Web assembly
  'wasm',
  // Misc static
  'txt', 'xml', 'rss', 'atom',
  // Manifest / config files served as static
  'manifest', 'appcache',
]);

// ─── Layer 3: Known noise domains — pure analytics/ad/CDN, never useful ────────
// Traffic to these is completely skipped (not even a visit record)
const SKIP_DOMAINS = new Set([
  // Google analytics / ads
  'google-analytics.com', 'analytics.google.com', 'stats.g.doubleclick.net',
  'doubleclick.net', 'googleadservices.com', 'googlesyndication.com',
  'googletagmanager.com', 'googletagservices.com', 'adservice.google.com',
  // Meta / Facebook tracking
  'connect.facebook.net', 'facebook.com',
  // Analytics vendors
  'hotjar.com', 'clarity.ms', 'fullstory.com', 'mouseflow.com',
  'segment.com', 'segment.io', 'mixpanel.com', 'amplitude.com',
  'heap.io', 'logrocket.com', 'smartlook.com',
  // Ad networks
  'criteo.com', 'criteo.net', 'pubmatic.com', 'rubiconproject.com',
  'openx.net', 'adroll.com', 'outbrain.com', 'taboola.com',
  'bidswitch.net', 'casalemedia.com', 'moatads.com',
  // CDN / infrastructure (no useful payload)
  'cloudflare-dns.com', 'cdn.cloudflare.net', 'ocsp.digicert.com',
  'ocsp.sectigo.com', 'crl.sectigo.com',
  // Error tracking
  'sentry.io', 'browser.sentry-cdn.com', 'bugsnag.com', 'rollbar.com',
  // Push/notification
  'onesignal.com', 'pusher.com', 'pushwoosh.com',
  // Performance monitoring
  'newrelic.com', 'nr-data.net', 'datadog-browser-agent.com',
  // Misc noise
  'recaptcha.net', 'hcaptcha.com',
]);

// ─── Layer 4: Noise URL path patterns — tracking/beacon/analytics endpoints ────
// Matched against the request path (not domain)
const SKIP_PATH_PATTERNS = [
  // Tracking pixels and beacons
  /^\/tracking/i,
  /^\/ptracking/i,           // YouTube /ptracking
  /^\/tr\b/i,                // Facebook pixel /tr
  /^\/pixel/i,
  /^\/beacon/i,
  /^\/collect/i,             // GA /collect
  /^\/analytics/i,
  /\/analytics\/collect/i,
  /^\/log$/i,
  /^\/ping$/i,
  /^\/telemetry/i,

  // YouTube noise endpoints
  /^\/api\/stats\//i,         // YouTube /api/stats/...
  /^\/videostats/i,
  /^\/api\/timedtext/i,       // YouTube subtitles (not user API data)
  /^\/youtubei\/v1\/log_event/i,

  // Common CDN / static asset path segments
  /\/assets\//i,
  /\/static\//i,
  /\/fonts\//i,
  /\/_next\/static\//i,       // Next.js static
  /\/__webpack/i,
  /\/cdn-cgi\//i,             // Cloudflare CDN
  /\/wp-content\/uploads\//i, // WordPress uploads

  // Service workers and manifests
  /^\/sw\.js$/i,
  /^\/service-worker\.js$/i,
  /^\/manifest\.json$/i,
  /^\/robots\.txt$/i,
  /^\/sitemap/i,
  /^\/favicon/i,

  // Auth/session management noise
  /^\/sockjs/i,
  /^\/socket\.io/i,

  // Common push notification paths
  /^\/push/i,
  /^\/subscribe/i,
];

// ─── Layer 5: Content-type classification ──────────────────────────────────────

const BINARY_PREFIXES = [
  'image/', 'video/', 'audio/', 'font/',
  'application/octet-stream', 'application/zip', 'application/gzip',
  'application/pdf', 'application/wasm', 'application/x-font',
];

const API_INCLUDES = [
  'application/json', 'application/graphql', 'application/graphql-response',
  'application/x-www-form-urlencoded', 'application/x-ndjson',
  'text/xml', 'application/xml', 'application/soap+xml',
];

const PAGE_INCLUDES = [
  'text/html', 'text/css', 'text/javascript',
  'application/javascript', 'application/x-javascript',
  'application/manifest+json',  // PWA manifest
];

// ─── Helpers ───────────────────────────────────────────────────────────────────

/** Get file extension from a URL path (lowercase, no dot). */
function getExtension(urlPath) {
  if (!urlPath) return '';
  // Strip query string
  const clean = urlPath.split('?')[0].split('#')[0];
  const last  = clean.split('/').pop() || '';
  const dot   = last.lastIndexOf('.');
  if (dot < 0) return '';
  return last.slice(dot + 1).toLowerCase().split(';')[0].trim(); // handle e.g. "css;charset=utf-8"
}

/** Extract root domain and subdomain from a host string. */
function extractDomainParts(host) {
  if (!host) return { rootDomain: '', subdomain: '' };
  const h = host.toLowerCase().replace(/:\d+$/, '');

  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return { rootDomain: h, subdomain: '' };
  if (h === 'localhost') return { rootDomain: 'localhost', subdomain: '' };

  const parts = h.split('.');
  if (parts.length <= 2) return { rootDomain: h, subdomain: '' };

  // Known second-level TLDs
  const KNOWN_SLD = ['co.uk', 'com.au', 'co.in', 'net.au', 'org.uk', 'ac.in', 'edu.au', 'gov.uk'];
  const lastTwo   = parts.slice(-2).join('.');
  if (KNOWN_SLD.includes(lastTwo) && parts.length > 2) {
    const rootDomain = parts.slice(-3).join('.');
    return { rootDomain, subdomain: parts.length > 3 ? h : '' };
  }

  return { rootDomain: parts.slice(-2).join('.'), subdomain: parts.length > 2 ? h : '' };
}

// ═══════════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════════════════

/** Layer 1: Skip non-useful HTTP methods. */
function isSkippedMethod(method) {
  return SKIP_METHODS.has((method || '').toUpperCase());
}

/** Layer 2: Skip by URL file extension — fast check before parsing body. */
function isSkippedExtension(urlPath) {
  return SKIP_EXTENSIONS.has(getExtension(urlPath));
}

/** Layer 3: Skip known noise/ad/analytics domains entirely. */
function isNoiseDomain(host) {
  if (!host) return false;
  const { rootDomain } = extractDomainParts(host);
  return SKIP_DOMAINS.has(rootDomain);
}

/** Layer 4: Skip known tracking/beacon/CDN paths. */
function isNoisePath(urlPath) {
  if (!urlPath) return false;
  const p = urlPath.split('?')[0]; // strip query for pattern check
  return SKIP_PATH_PATTERNS.some(re => re.test(p));
}

/** Layer 5a: Binary content-type → always skip. */
function isBinaryResponse(contentType) {
  if (!contentType) return false;
  const ct = contentType.toLowerCase();
  return BINARY_PREFIXES.some(t => ct.startsWith(t));
}

/** Layer 5b: Is this an API (JSON/GraphQL) response worth capturing? */
function isApiResponse(contentType, responseBody) {
  if (!contentType) {
    if (typeof responseBody === 'object' && responseBody !== null) return true;
    if (typeof responseBody === 'string') {
      const t = responseBody.trim();
      return t.startsWith('{') || t.startsWith('[');
    }
    return false;
  }
  const ct = contentType.toLowerCase();
  if (API_INCLUDES.some(t => ct.includes(t))) return true;
  if (PAGE_INCLUDES.some(t => ct.includes(t))) return false;
  if (BINARY_PREFIXES.some(t => ct.startsWith(t))) return false;
  return false;
}

/** Layer 6: Check if host is in user's allowed domain list (including subdomains). */
function isAllowedDomain(host, allowedDomains) {
  if (!host || !Array.isArray(allowedDomains) || allowedDomains.length === 0) return false;
  const { rootDomain } = extractDomainParts(host);
  return allowedDomains.includes(rootDomain);
}

/**
 * Master filter — runs ALL layers. Returns:
 *   'skip'  → drop completely (noise/binary/tracking)
 *   'visit' → send lightweight record only (page visit)
 *   'api'   → send full request+response data (API call on allowed domain)
 */
function classify(event, allowedDomains) {
  const { method, path: urlPath, host, contentType, responseSize } = event;

  // L1: Method
  if (isSkippedMethod(method)) return 'skip';

  // L2: Extension (e.g. .ttf, .woff, .png, .css, .js)
  if (isSkippedExtension(urlPath)) return 'skip';

  // L3: Noise domain
  if (isNoiseDomain(host)) return 'skip';

  // L4: Tracking/beacon path
  if (isNoisePath(urlPath)) return 'skip';

  // L5a: Binary content-type
  if (isBinaryResponse(contentType)) return 'skip';

  // L6: Minimum response size — skip tiny beacons/pings (< 8 bytes)
  if (typeof responseSize === 'number' && responseSize > 0 && responseSize < 8) return 'skip';

  // Determine if domain is allowed
  const allowed = isAllowedDomain(host, allowedDomains);

  // L5b: API vs page visit
  const api = isApiResponse(contentType, event.responseBody);

  if (allowed && api) return 'api';      // full capture
  return 'visit';                        // lightweight visit record
}

/**
 * Sanitize a value: remove null bytes, truncate large strings.
 */
function sanitize(val, depth = 0) {
  if (depth > 6) return '[truncated]';
  if (val === null || val === undefined) return val;
  if (typeof val === 'string') {
    const clean = val.replace(/\x00/g, '');
    return clean.length > 8000 ? clean.slice(0, 8000) + '…' : clean;
  }
  if (Buffer.isBuffer(val)) return '[binary data]';
  if (Array.isArray(val)) return val.slice(0, 30).map(v => sanitize(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      const cleanKey = String(k).replace(/\x00/g, '').replace(/\./g, '_');
      if (cleanKey) out[cleanKey] = sanitize(v, depth + 1);
    }
    return out;
  }
  return val;
}

/**
 * Build the normalized event object to send to server.
 */
function buildEvent(rawEvent, decision) {
  const { rootDomain, subdomain } = extractDomainParts(rawEvent.host || '');

  const base = {
    captured_at:     rawEvent.captured_at,
    method:          rawEvent.method,
    url:             (rawEvent.url || '').slice(0, 2000),
    root_domain:     rootDomain,
    subdomain,
    host:            rawEvent.host || '',
    path:            (rawEvent.path || '/').slice(0, 500),
    query_string:    (rawEvent.query_string || '').slice(0, 500),
    response_status: rawEvent.response_status,
    duration_ms:     rawEvent.duration_ms,
    is_api_call:     decision === 'api',
    is_allowed:      decision === 'api' || decision === 'visit_allowed',
  };

  if (decision === 'api') {
    base.request_body  = sanitize(rawEvent.request_body);
    base.response_body = sanitize(rawEvent.response_body);
  }

  return base;
}

module.exports = {
  classify,
  isSkippedMethod,
  isSkippedExtension,
  isNoiseDomain,
  isNoisePath,
  isBinaryResponse,
  isApiResponse,
  isAllowedDomain,
  extractDomainParts,
  sanitize,
  buildEvent,
};
