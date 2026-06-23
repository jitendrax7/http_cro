// server/index.js — Main Express server
require('dotenv').config();
const express    = require('express');
const cors       = require('cors');
const morgan     = require('morgan');
const helmet     = require('helmet');
const cookieParser = require('cookie-parser');
const mongoose   = require('mongoose');
const path       = require('path');

const authRoutes    = require('./routes/auth');
const trafficRoutes = require('./routes/traffic');
const adminRoutes   = require('./routes/admin');
const domainRoutes  = require('./routes/domains');

const app    = express();
const PORT   = process.env.PORT || 4000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/httpmonitor';

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(morgan('dev'));

// ─── MongoDB ──────────────────────────────────────────────────────────────────
mongoose.connect(MONGO_URI)
  .then(() => console.log(`[DB] Connected: ${MONGO_URI}`))
  .catch(err => { console.error('[DB] Error:', err.message); process.exit(1); });

// ─── API Routes ───────────────────────────────────────────────────────────────
app.use('/api/auth',    authRoutes);
app.use('/api/traffic', trafficRoutes);
app.use('/api/domains', domainRoutes);
app.use('/admin',       adminRoutes);

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status:    'ok',
    service:   'HTTP Monitor Server',
    version:   '3.0.0',
    db:        mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    uptime:    Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

// ─── Serve React admin dashboard (built Vite output) ─────────────────────────
const ADMIN_DIST = path.join(__dirname, '..', 'admin', 'dist');
const fs = require('fs');
if (fs.existsSync(ADMIN_DIST)) {
  app.use(express.static(ADMIN_DIST));
  // SPA catch-all — serves index.html for any non-API route
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api') && !req.path.startsWith('/admin/api')) {
      res.sendFile(path.join(ADMIN_DIST, 'index.html'));
    } else {
      res.status(404).json({ error: 'Not found' });
    }
  });
} else {
  app.get('/', (req, res) => res.json({
    status: 'ok', service: 'HTTP Monitor Server v3.0',
    note: 'Admin dashboard not built yet. Run: cd admin && npm run build'
  }));
}

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[Error]', err.stack);
  res.status(500).json({ error: 'Internal server error' });
});

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n  ╔══════════════════════════════════════════════════════╗`);
  console.log(`  ║    HTTP Monitor Server v3.0.0                        ║`);
  console.log(`  ║    API:    http://localhost:${PORT}                      ║`);
  console.log(`  ║    Admin:  http://localhost:${PORT}  (React dashboard)    ║`);
  console.log(`  ╚══════════════════════════════════════════════════════╝\n`);
});
