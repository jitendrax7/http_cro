// models/User.js — Mongoose User model
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');
const crypto   = require('crypto');

const userSchema = new mongoose.Schema({
  username:  { type: String, unique: true, required: true, lowercase: true, trim: true },
  password:  { type: String, required: true },
  apiToken:  { type: String, unique: true, sparse: true },  // simple random token, no JWT
  createdAt: { type: Date, default: Date.now },
  lastSeen:  { type: Date }
});

// Hash password before save
userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

// Generate and assign a new API token
userSchema.methods.generateToken = function() {
  this.apiToken = crypto.randomBytes(32).toString('hex');
  return this.apiToken;
};

// Verify password
userSchema.methods.verifyPassword = function(plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
