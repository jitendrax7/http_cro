// models/Visit.js — Lightweight domain visit record
// ONE document per (username + rootDomain + subdomain)
// Repeated visits just update lastSeen + visitCount — no path tracking for visits
'use strict';
const mongoose = require('mongoose');

const visitSchema = new mongoose.Schema({
  userId:     { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  username:   { type: String, required: true, index: true },

  // Domain identity — this IS the dedup key
  rootDomain: { type: String, index: true },   // "leetcode.com"
  subdomain:  { type: String, default: '' },   // "api.leetcode.com" or ""
  host:       { type: String },                // full host string

  // Visit timing
  firstSeen:  { type: Date, required: true },  // set once on insert
  lastSeen:   { type: Date, required: true },  // updated every visit
  visitCount: { type: Number, default: 1 },   // total visits to this domain/subdomain

  // Metadata (from last visit)
  lastUrl:      { type: String },              // last URL visited on this domain
  isAllowed:    { type: Boolean, default: false },
  activityDate: { type: String },              // "YYYY-MM-DD" of last visit
});

// ─── Unique dedup key: one record per (user, rootDomain, subdomain) ───────────
visitSchema.index(
  { username: 1, rootDomain: 1, subdomain: 1 },
  { unique: true, name: 'visit_domain_dedup' }
);

// Query indexes
visitSchema.index({ username: 1, lastSeen: -1 });
visitSchema.index({ username: 1, rootDomain: 1, lastSeen: -1 });

module.exports = mongoose.model('Visit', visitSchema);
