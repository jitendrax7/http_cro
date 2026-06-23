// routes/traffic.js — Traffic ingestion with visit deduplication
'use strict';
const express       = require('express');
const router        = express.Router();
const User          = require('../models/User');
const Traffic       = require('../models/Traffic');
const Visit         = require('../models/Visit');
const AllowedDomain = require('../models/AllowedDomain');

// ─── Agent auth middleware ────────────────────────────────────────────────────
async function authenticate(req, res, next) {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '').trim()
             || req.headers['x-api-token'];
  if (!token) return res.status(401).json({ error: 'No token provided' });

  const user = await User.findOne({ apiToken: token });
  if (!user)  return res.status(401).json({ error: 'Invalid token' });

  user.lastSeen = new Date();
  await user.save();
  req.user = user;
  next();
}

// ─── Sanitize: strip null bytes (prevents BSON errors) ───────────────────────
function sanitize(val, depth = 0) {
  if (depth > 5) return '[truncated]';
  if (typeof val === 'string') return val.replace(/\x00/g, '');
  if (Buffer.isBuffer(val))   return '[binary]';
  if (Array.isArray(val))     return val.slice(0, 20).map(v => sanitize(v, depth + 1));
  if (val && typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      const cleanKey = k.replace(/\x00/g, '').replace(/\./g, '_');
      if (cleanKey) out[cleanKey] = sanitize(v, depth + 1);
    }
    return out;
  }
  return val;
}

function toDateStr(d) {
  return new Date(d).toISOString().slice(0, 10);
}

// ─── POST /api/traffic — receive batch of events from agent ──────────────────
router.post('/', authenticate, async (req, res) => {
  try {
    const { events } = req.body;
    if (!Array.isArray(events) || events.length === 0)
      return res.status(400).json({ error: 'events array required' });

    // Server-side allowed domain check
    const allowedDocs = await AllowedDomain.find({
      username: req.user.username,
      enabled:  true
    }).select('domain').lean();
    const allowedSet = new Set(allowedDocs.map(d => d.domain));

    const fullDocs    = [];  // full API traffic (insert each)
    const visitOps    = [];  // visit upsert operations (deduplicated)

    for (const ev of events) {
      const capturedAt   = ev.captured_at ? new Date(ev.captured_at) : new Date();
      const activityDate = toDateStr(capturedAt);
      const rootDomain   = (ev.root_domain  || ev.rootDomain || '').toLowerCase();
      const subdomain    = (ev.subdomain     || '').toLowerCase();
      const evPath       = (ev.path          || ev.endpoint || '/').slice(0, 500);
      const method       = (ev.method        || 'GET').toUpperCase();
      const isAllowed    = allowedSet.has(rootDomain);
      const isApiCall    = ev.is_api_call ?? ev.isApiCall ?? false;

      const base = {
        userId:     req.user._id,
        username:   req.user.username,
        method,
        url:        (ev.url || '').slice(0, 2000),
        rootDomain,
        subdomain,
        host:       ev.host || rootDomain,
        path:       evPath,
        responseStatus: ev.response_status ?? ev.responseStatus,
        durationMs: ev.duration_ms  || ev.durationMs || 0,
        activityDate,
        isAllowed,
      };

      if (isAllowed && isApiCall) {
        // ── Full API traffic record (always insert — each call has unique payload)
        fullDocs.push({
          ...base,
          capturedAt,
          requestBody:  sanitize(ev.request_body  || ev.requestBody  || ''),
          responseBody: sanitize(ev.response_body || ev.responseBody || ''),
        });

      } else {
        // ── Visit: upsert on (username, rootDomain, subdomain) — NO path tracking
        // One record per domain/subdomain — just update lastSeen + visitCount
        visitOps.push({
          updateOne: {
            filter: {
              username:   req.user.username,
              rootDomain,
              subdomain,
            },
            update: {
              $set: {
                lastSeen:     capturedAt,
                lastUrl:      (ev.url || '').slice(0, 2000),
                host:         ev.host || rootDomain,
                isAllowed,
                activityDate,
              },
              $setOnInsert: {
                userId:    req.user._id,
                firstSeen: capturedAt,
              },
              $inc: { visitCount: 1 },
            },
            upsert: true,
          },
        });
      }
    }

    const results = { full: 0, visits: 0, visitNew: 0, visitUpdated: 0, errors: [] };

    // Insert full API traffic (ordered:false = one bad doc doesn't block rest)
    if (fullDocs.length) {
      try {
        const r = await Traffic.insertMany(fullDocs, { ordered: false });
        results.full = r.length;
      } catch (err) {
        // Partial success possible with ordered:false
        results.full = err.insertedDocs?.length || 0;
        results.errors.push(`traffic: ${err.message?.slice(0, 120)}`);
      }
    }

    // Upsert visits (deduplicated)
    if (visitOps.length) {
      try {
        const r = await Visit.bulkWrite(visitOps, { ordered: false });
        results.visitNew     = r.upsertedCount;   // brand-new URLs
        results.visitUpdated = r.modifiedCount;   // existing URLs (just updated lastSeen)
        results.visits       = r.upsertedCount + r.modifiedCount;
      } catch (err) {
        results.errors.push(`visits: ${err.message?.slice(0, 120)}`);
      }
    }

    res.json({ ok: true, inserted: results });
  } catch (err) {
    console.error('Traffic insert error:', err.message);
    res.status(500).json({ error: 'Failed to store traffic' });
  }
});

module.exports = router;


