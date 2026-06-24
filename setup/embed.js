// setup/embed.js — Pre-build script
// Reads all agent source files and embeds them as base64 JSON
// Run BEFORE pkg to ensure all agent code is baked into the exe

const fs   = require('fs');
const path = require('path');

const AGENT_SRC  = path.join(__dirname, '..', 'agent');
const EMBED_DIR  = path.join(__dirname, 'embedded');
const EMBED_FILE = path.join(EMBED_DIR, 'agent-files.json');

console.log('[embed] Embedding agent source files...');

if (!fs.existsSync(EMBED_DIR)) fs.mkdirSync(EMBED_DIR, { recursive: true });

const files = {};

// Embed ALL .js files in the agent root directory (not node_modules)
const agentRootFiles = fs.readdirSync(AGENT_SRC).filter(f =>
  f.endsWith('.js') && !f.startsWith('_')  // skip temp files
);

for (const fname of agentRootFiles) {
  const fpath = path.join(AGENT_SRC, fname);
  if (fs.statSync(fpath).isFile()) {
    files[fname] = fs.readFileSync(fpath, 'base64');
    console.log(`  [embed] + ${fname} (${(fs.statSync(fpath).size / 1024).toFixed(1)} KB)`);
  }
}

// Always embed package.json
const pkgPath = path.join(AGENT_SRC, 'package.json');
if (fs.existsSync(pkgPath) && !files['package.json']) {
  files['package.json'] = fs.readFileSync(pkgPath, 'base64');
  console.log(`  [embed] + package.json`);
}

const manifest = {
  version:   '3.0.0',
  builtAt:   new Date().toISOString(),
  fileCount: Object.keys(files).length,
  files
};

fs.writeFileSync(EMBED_FILE, JSON.stringify(manifest, null, 0));
console.log(`[embed] Done. ${Object.keys(files).length} files embedded → ${EMBED_FILE}`);
console.log('[embed] Total size:', (fs.statSync(EMBED_FILE).size / 1024 / 1024).toFixed(2), 'MB');
