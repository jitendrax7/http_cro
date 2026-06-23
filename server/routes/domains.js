// routes/domains.js — Allowed domain management (per-user, admin-only write, agent read)
'use strict';
const express       = require('express');
const router        = express.Router();
const AllowedDomain = require('../models/AllowedDomain');
const User          = require('../models/User');

// ─── Admin auth middleware (JWT cookie) ───────────────────────────────────────
const jwt = require('jsonwebtoken');
const JWT_SECRET  = process.env.ADMIN_JWT_SECRET || 'admin-jwt-secret';
const COOKIE_NAME = 'hm_admin';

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

// ─── Agent auth middleware (API token) ────────────────────────────────────────
async function requireApiToken(req, res, next) {
  const token = (req.headers['authorization'] || '').replace('Bearer ', '').trim()
             || req.headers['x-api-token'];
  if (!token) return res.status(401).json({ error: 'No token provided' });
  const user = await User.findOne({ apiToken: token });
  if (!user)  return res.status(401).json({ error: 'Invalid token' });
  req.agentUser = user;
  next();
}

// ─────────────────────────────────────────────────────────────────────────────
// AGENT endpoint — returns ONLY domain list for this token's user (minimal data)
// GET /api/domains/list
// ─────────────────────────────────────────────────────────────────────────────
router.get('/list', requireApiToken, async (req, res) => {
  try {
    const domains = await AllowedDomain.find({
      username: req.agentUser.username,
      enabled:  true
    }).select('domain -_id').lean();
    // Return only an array of domain strings — agent doesn't need extra fields
    res.json({ domains: domains.map(d => d.domain) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN endpoints — full CRUD, require JWT cookie
// ─────────────────────────────────────────────────────────────────────────────

// GET /api/domains/:username — list all domains for a user
router.get('/:username', requireAdmin, async (req, res) => {
  try {
    const domains = await AllowedDomain.find({ username: req.params.username })
      .select('domain enabled addedAt addedBy _id')
      .sort({ addedAt: -1 })
      .lean();
    res.json({ domains });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/domains/:username — add a domain for a user
router.post('/:username', requireAdmin, async (req, res) => {
  try {
    const { domain } = req.body;
    if (!domain || typeof domain !== 'string')
      return res.status(400).json({ error: 'domain is required' });

    // Normalize: strip protocol/path, get root domain only
    const normalized = domain.trim().toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');

    // Check user exists
    const user = await User.findOne({ username: req.params.username });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const doc = await AllowedDomain.findOneAndUpdate(
      { username: req.params.username, domain: normalized },
      { username: req.params.username, userId: user._id, domain: normalized, enabled: true, addedAt: new Date() },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.json({ ok: true, domain: doc });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'Domain already exists for this user' });
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/domains/:username/:id — toggle enabled/disabled
router.patch('/:username/:id', requireAdmin, async (req, res) => {
  try {
    const { enabled } = req.body;
    const doc = await AllowedDomain.findOneAndUpdate(
      { _id: req.params.id, username: req.params.username },
      { enabled: !!enabled },
      { new: true }
    );
    if (!doc) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true, domain: doc });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/domains/:username/:id — remove a domain
router.delete('/:username/:id', requireAdmin, async (req, res) => {
  try {
    const doc = await AllowedDomain.findOneAndDelete({
      _id: req.params.id,
      username: req.params.username
    });
    if (!doc) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
