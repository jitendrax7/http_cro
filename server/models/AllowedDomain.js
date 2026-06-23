// models/AllowedDomain.js — Per-user allowed domain whitelist
'use strict';
const mongoose = require('mongoose');

const allowedDomainSchema = new mongoose.Schema({
  username:  { type: String, required: true, index: true },        // which user this applies to
  userId:    { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  domain:    { type: String, required: true },                     // root domain e.g. "leetcode.com"
  enabled:   { type: Boolean, default: true },
  addedAt:   { type: Date, default: Date.now },
  addedBy:   { type: String, default: 'admin' }                   // which admin added it
}, { timestamps: false });

// Each user can only have one entry per domain
allowedDomainSchema.index({ username: 1, domain: 1 }, { unique: true });

module.exports = mongoose.model('AllowedDomain', allowedDomainSchema);
