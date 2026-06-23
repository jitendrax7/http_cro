// routes/auth.js — Simple auth: check username, register, login (no JWT)
const express = require('express');
const router  = express.Router();
const User    = require('../models/User');

// POST /api/auth/check — does this username exist?
router.post('/check', async (req, res) => {
  try {
    const { username } = req.body;
    if (!username || username.trim().length < 1)
      return res.status(400).json({ error: 'Username required' });

    const exists = await User.exists({ username: username.trim().toLowerCase() });
    return res.json({ exists: !!exists });
  } catch (err) {
    console.error('Check error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/register — create new user
router.post('/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    if (password.length < 4)
      return res.status(400).json({ error: 'Password min 4 characters' });

    const existing = await User.findOne({ username: username.trim().toLowerCase() });
    if (existing)
      return res.status(409).json({ error: 'Username already taken' });

    const user = new User({ username: username.trim().toLowerCase(), password });
    const token = user.generateToken();
    await user.save();

    return res.json({ success: true, token, username: user.username });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Registration failed' });
  }
});

// POST /api/auth/login — login, returns token
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });

    const user = await User.findOne({ username: username.trim().toLowerCase() });
    if (!user)
      return res.status(401).json({ error: 'Invalid username or password' });

    const valid = await user.verifyPassword(password);
    if (!valid)
      return res.status(401).json({ error: 'Invalid username or password' });

    // Refresh token on each login
    const token = user.generateToken();
    user.lastSeen = new Date();
    await user.save();

    return res.json({ success: true, token, username: user.username });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

module.exports = router;
