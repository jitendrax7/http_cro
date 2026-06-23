// routes/admin.js — Admin API (JWT-cookie auth, no HTML serving)
'use strict';
const express       = require('express');
const router        = express.Router();
const jwt           = require('jsonwebtoken');
const User          = require('../models/User');
const Traffic       = require('../models/Traffic');
const Visit         = require('../models/Visit');
const AllowedDomain = require('../models/AllowedDomain');

const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
const JWT_SECRET     = process.env.ADMIN_JWT_SECRET || 'admin-jwt-secret';
const COOKIE_NAME    = 'hm_admin';
const TOKEN_TTL      = '24h';

// ─── Auth middleware ──────────────────────────────────────────────────────────
function requireAdmin(req, res, next) {
  const token = req.cookies && req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Admin auth required' });
  try {
    jwt.verify(token, JWT_SECRET);
    next();
  } catch (_) {
    res.clearCookie(COOKIE_NAME);
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
}

// ─── POST /admin/login ────────────────────────────────────────────────────────
router.post('/login', express.json(), (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password)
    return res.status(400).json({ error: 'Username and password required' });
  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD)
    return res.status(401).json({ error: 'Invalid credentials' });

  const token = jwt.sign({ role: 'admin' }, JWT_SECRET, { expiresIn: TOKEN_TTL });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, secure: false, sameSite: 'strict',
    maxAge: 24 * 60 * 60 * 1000
  });
  res.json({ ok: true });
});

// ─── GET /admin/logout ────────────────────────────────────────────────────────
router.get('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME);
  res.json({ ok: true });
});

// ─── GET /admin/api/me ────────────────────────────────────────────────────────
router.get('/api/me', requireAdmin, (req, res) => {
  res.json({ username: ADMIN_USERNAME, role: 'admin' });
});

// ─── GET /admin/api/stats ─────────────────────────────────────────────────────
router.get('/api/stats', requireAdmin, async (req, res) => {
  try {
    const [totalTraffic, totalVisits, totalUsers] = await Promise.all([
      Traffic.countDocuments(),
      Visit.countDocuments(),
      User.countDocuments()
    ]);

    const topDomains = await Traffic.aggregate([
      { $group: { _id: '$rootDomain', count: { $sum: 1 }, lastSeen: { $max: '$capturedAt' } } },
      { $sort: { count: -1 } },
      { $limit: 10 }
    ]);

    const recentUsers = await User.find()
      .select('username lastSeen createdAt')
      .sort({ lastSeen: -1 })
      .limit(10)
      .lean();

    res.json({ totalTraffic, totalVisits, totalUsers, topDomains, recentUsers });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/users ─────────────────────────────────────────────────────
router.get('/api/users', requireAdmin, async (req, res) => {
  try {
    const users = await User.find()
      .select('username lastSeen createdAt')
      .sort({ lastSeen: -1 })
      .lean();

    // Attach counts for each user
    const withCounts = await Promise.all(users.map(async u => {
      const [trafficCount, visitCount, domainCount] = await Promise.all([
        Traffic.countDocuments({ username: u.username }),
        Visit.countDocuments({ username: u.username }),
        AllowedDomain.countDocuments({ username: u.username })
      ]);
      return { ...u, trafficCount, visitCount, domainCount };
    }));

    res.json({ users: withCounts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/tree/:username — Root domains for a user ─────────────────
// Returns ONLY root domain summaries (not full data) — lazy load
router.get('/api/tree/:username', requireAdmin, async (req, res) => {
  try {
    const { username } = req.params;

    // Aggregate from Traffic (full API calls)
    const apiDomains = await Traffic.aggregate([
      { $match: { username } },
      { $group: {
          _id: '$rootDomain',
          hits: { $sum: 1 },
          lastSeen: { $max: '$capturedAt' },
          methods: { $addToSet: '$method' }
      }},
      { $sort: { hits: -1 } }
    ]);

    // Aggregate from Visits
    const visitDomains = await Visit.aggregate([
      { $match: { username } },
      { $group: {
          _id: '$rootDomain',
          visits: { $sum: '$visitCount' },  // total visit count across all paths
          lastSeen: { $max: '$lastSeen' },   // most recent visit to this domain
          isAllowed: { $max: '$isAllowed' }
      }},
      { $sort: { visits: -1 } }
    ]);

    // Merge into one list
    const domainMap = {};
    for (const d of apiDomains) {
      domainMap[d._id] = { rootDomain: d._id, apiHits: d.hits, visits: 0,
        lastSeen: d.lastSeen, isAllowed: true };
    }
    for (const d of visitDomains) {
      if (domainMap[d._id]) {
        domainMap[d._id].visits   = d.visits;
        const existing = domainMap[d._id].lastSeen;
        if (d.lastSeen > existing) domainMap[d._id].lastSeen = d.lastSeen;
      } else {
        domainMap[d._id] = { rootDomain: d._id, apiHits: 0, visits: d.visits,
          lastSeen: d.lastSeen, isAllowed: d.isAllowed };
      }
    }

    const domains = Object.values(domainMap)
      .sort((a, b) => (b.apiHits + b.visits) - (a.apiHits + a.visits));

    res.json({ username, domains });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/tree/:username/:rootDomain — Subdomains + paths ──────────
router.get('/api/tree/:username/:rootDomain', requireAdmin, async (req, res) => {
  try {
    const { username, rootDomain } = req.params;

    // API traffic paths (full data calls)
    const apiPaths = await Traffic.aggregate([
      { $match: { username, rootDomain } },
      { $group: {
          _id: { subdomain: '$subdomain', path: '$path', method: '$method' },
          hits: { $sum: 1 },
          lastSeen: { $max: '$capturedAt' },
          statuses: { $addToSet: '$responseStatus' }
      }},
      { $sort: { hits: -1 } },
      { $limit: 100 }
    ]);

    // Visit paths (lightweight) — now domain-level, one doc per subdomain
    const visitPaths = await Visit.find({ username, rootDomain })
      .select('subdomain host lastUrl firstSeen lastSeen visitCount isAllowed')
      .sort({ lastSeen: -1 })
      .limit(100)
      .lean();

    // Group into subdomains
    const subMap = {};
    const rootPaths = [];

    const addApiToGroup = (item) => {
      const { subdomain, path, method } = item._id;
      const entry = {
        path:      path || '/',
        method,
        hits:      item.hits,
        lastSeen:  item.lastSeen,
        isApiCall: true,
        statuses:  item.statuses || []
      };
      if (!subdomain || subdomain === rootDomain) {
        rootPaths.push(entry);
      } else {
        if (!subMap[subdomain]) subMap[subdomain] = [];
        subMap[subdomain].push(entry);
      }
    };

    const addVisitToGroup = (item) => {
      const sub = item.subdomain || '';
      const entry = {
        path:       '/',
        method:     'CONNECT',
        hits:       item.visitCount || 1,
        lastSeen:   item.lastSeen,
        firstSeen:  item.firstSeen,
        lastUrl:    item.lastUrl || '',
        isApiCall:  false,
        isAllowed:  item.isAllowed,
        statuses:   []
      };
      if (!sub || sub === rootDomain) {
        rootPaths.push(entry);
      } else {
        if (!subMap[sub]) subMap[sub] = [];
        subMap[sub].push(entry);
      }
    };

    for (const p of apiPaths)   addApiToGroup(p);
    for (const p of visitPaths) addVisitToGroup(p);

    const subdomains = Object.entries(subMap).map(([subdomain, paths]) => ({
      subdomain,
      paths: paths.sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen))
    }));

    res.json({ username, rootDomain, rootPaths, subdomains });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/traffic — Paginated traffic records ──────────────────────
router.get('/api/traffic', requireAdmin, async (req, res) => {
  try {
    const { username, rootDomain, subdomain, path: evPath,
            method, status, date, limit = 50, skip = 0, type = 'api' } = req.query;

    const filter = {};
    if (username)   filter.username   = username;
    if (rootDomain) filter.rootDomain = rootDomain;
    if (subdomain)  filter.subdomain  = subdomain;
    if (evPath)     filter.path       = new RegExp(evPath, 'i');
    if (method)     filter.method     = method.toUpperCase();
    if (status)     filter.responseStatus = Number(status);
    if (date)       filter.activityDate   = date; // "YYYY-MM-DD"

    const isVisit = type === 'visit';
    const Model   = isVisit ? Visit : Traffic;
    const sortKey = isVisit ? { lastSeen: -1 } : { capturedAt: -1 };

    const [rows, total] = await Promise.all([
      Model.find(filter).sort(sortKey)
        .limit(Math.min(Number(limit), 100))
        .skip(Number(skip))
        .lean(),
      Model.countDocuments(filter)
    ]);

    res.json({ total, rows, skip: Number(skip), limit: Number(limit) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/traffic/:id — Single record detail ───────────────────────
router.get('/api/traffic/:id', requireAdmin, async (req, res) => {
  try {
    let record = await Traffic.findById(req.params.id).lean();
    if (!record) record = await Visit.findById(req.params.id).lean();
    if (!record) return res.status(404).json({ error: 'Not found' });
    res.json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /admin/api/users/:username/activity — Activity by date ──────────────
router.get('/api/users/:username/activity', requireAdmin, async (req, res) => {
  try {
    const { username } = req.params;
    const { days = 30 } = req.query;

    const since = new Date(Date.now() - Number(days) * 86400000);

    const [apiActivity, visitActivity] = await Promise.all([
      Traffic.aggregate([
        { $match: { username, capturedAt: { $gte: since } } },
        { $group: { _id: '$activityDate', count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      Visit.aggregate([
        { $match: { username, lastSeen: { $gte: since } } },
        { $group: { _id: '$activityDate', count: { $sum: '$visitCount' } } },
        { $sort: { _id: 1 } }
      ])
    ]);

    res.json({ username, apiActivity, visitActivity });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
