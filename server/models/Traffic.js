// models/Traffic.js — Full API traffic record (only for allowed domains + API responses)
'use strict';
const mongoose = require('mongoose');

const trafficSchema = new mongoose.Schema({
  userId:         { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  username:       { type: String, required: true, index: true },
  capturedAt:     { type: Date, required: true, index: true },
  activityDate:   { type: String, index: true },     // "2026-06-23"
  method:         { type: String },
  url:            { type: String },
  rootDomain:     { type: String, index: true },     // "chatgpt.com"
  subdomain:      { type: String },                  // "api.chatgpt.com" or ""
  host:           { type: String, index: true },     // full host
  path:           { type: String },
  queryString:    { type: String },
  requestBody:    { type: mongoose.Schema.Types.Mixed },
  responseStatus: { type: Number, index: true },
  responseBody:   { type: mongoose.Schema.Types.Mixed },
  durationMs:     { type: Number },
  createdAt:      { type: Date, default: Date.now }
}, {});

trafficSchema.index({ username: 1, capturedAt:  -1 });
trafficSchema.index({ username: 1, rootDomain: 1, capturedAt: -1 });
trafficSchema.index({ username: 1, rootDomain: 1, path: 1 });

module.exports = mongoose.model('Traffic', trafficSchema);
