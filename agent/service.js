// agent/service.js — Windows service installer/uninstaller using node-windows
// node-windows installs a winsw C wrapper that properly signals SCM: START_PENDING -> RUNNING
'use strict';

const path = require('path');
const fs   = require('fs');
const { Service } = require('node-windows');

// The node.exe to use: prefer the one we bundled in ProgramData, fall back to system
const RUNTIME_NODE = path.join('C:\\ProgramData\\cro\\runtime\\node.exe');
const nodeExe = fs.existsSync(RUNTIME_NODE) ? RUNTIME_NODE : process.execPath;

const svc = new Service({
  name:        'cro',
  description: 'cro — network agent',
  script:      path.join(__dirname, 'index.js'),
  // Use our bundled node so no system-wide Node.js is required
  execPath:    nodeExe,
  nodeOptions: [],
  env: [
    { name: 'NODE_ENV',      value: 'production' },
    { name: 'ALLUSERSPROFILE', value: 'C:\\ProgramData' }
  ],
  wait:         2,      // seconds before first restart attempt
  grow:         0.25,   // backoff multiplier
  maxRestarts:  10,     // max restart attempts
  abortOnError: false,  // keep trying even on repeated errors
  stopparentfirst: false
});

const action = process.argv[2];

if (action === 'install') {
  svc.on('install', () => {
    console.log('[Service] Installed. Starting...');
    svc.start();
  });
  svc.on('start', () => {
    console.log('[Service] Started successfully.');
    process.exit(0);
  });
  svc.on('error', (err) => {
    console.error('[Service] Install error:', err);
    process.exit(1);
  });
  console.log('[Service] Installing cro via node-windows...');
  svc.install();

} else if (action === 'uninstall') {
  svc.on('uninstall', () => {
    console.log('[Service] Uninstalled.');
    process.exit(0);
  });
  svc.on('error', (err) => {
    console.error('[Service] Uninstall error:', err);
    process.exit(1);
  });
  console.log('[Service] Uninstalling cro...');
  svc.uninstall();

} else if (action === 'start') {
  svc.on('start',  () => { console.log('[Service] Started.'); process.exit(0); });
  svc.on('error',  (e) => { console.error('[Service] Error:', e); process.exit(1); });
  svc.start();

} else if (action === 'stop') {
  svc.on('stop',   () => { console.log('[Service] Stopped.'); process.exit(0); });
  svc.on('error',  (e) => { console.error('[Service] Error:', e); process.exit(1); });
  svc.stop();

} else {
  console.log('Usage: node service.js [install|uninstall|start|stop]');
  process.exit(1);
}
