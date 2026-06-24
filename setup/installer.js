// setup/installer.js — Main single-file installer
// Built into HTTPMonitorSetup.exe via pkg
// This runs on the USER'S Windows machine as Administrator

'use strict';

process.title = 'cro Setup';

const readline  = require('readline');
const https     = require('https');
const http      = require('http');
const fs        = require('fs');
const path      = require('path');
const os        = require('os');
const { execSync, exec, spawn } = require('child_process');

// ─── Config (baked in at build time) ─────────────────────────────────────────
const SERVER_URL   = process.env.MONITOR_SERVER || 'http://13.60.64.227:4000';
const INSTALL_DIR  = 'C:\\ProgramData\\cro';
const CONFIG_DIR   = INSTALL_DIR;
const SERVICE_NAME = 'cro';
const PROXY_PORT   = 8877;
const NODE_VER     = '18.20.4';

// ─── Embedded agent files (base64) ────────────────────────────────────────────
// pkg bundles the embedded/ directory into the exe snapshot at build time.
// __dirname inside pkg resolves to the snapshot path automatically.
let EMBEDDED_FILES = null;
try {
  const embedPath = path.join(__dirname, 'embedded', 'agent-files.json');
  EMBEDDED_FILES = JSON.parse(fs.readFileSync(embedPath, 'utf8'));
} catch (_) {
  EMBEDDED_FILES = null; // will fall back to local ../agent copy if running from source
}

// ─── Console UI helpers ───────────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m',  bold:    '\x1b[1m',
  cyan:  '\x1b[36m', green:   '\x1b[32m',
  red:   '\x1b[31m', yellow:  '\x1b[33m',
  gray:  '\x1b[90m', white:   '\x1b[97m',
  magenta: '\x1b[35m', blue: '\x1b[34m'
};

function c(color, text) { return C[color] + text + C.reset; }

function banner() {
  console.clear();
  console.log(c('cyan', '  ╔══════════════════════════════════════════════════════╗'));
  console.log(c('cyan', '  ║') + c('bold', '       cro  —  Setup v2.0                              ') + c('cyan', '║'));
  console.log(c('cyan', '  ║') + c('gray', '       Agent Installer                               ') + c('cyan', '║'));
  console.log(c('cyan', '  ╚══════════════════════════════════════════════════════╝'));
  console.log();
}

function step(n, total, msg) {
  console.log(`  ${c('gray', `[${n}/${total}]`)} ${c('white', msg)}`);
}

function ok(msg)   { console.log(`         ${c('green', '✓')} ${msg}`); }
function warn(msg) { console.log(`         ${c('yellow', '⚠')} ${msg}`); }
function fail(msg) { console.log(`         ${c('red', '✗')} ${msg}`); }
function info(msg) { console.log(`  ${c('gray', msg)}`); }

function hr() {
  console.log(`  ${c('gray', '─────────────────────────────────────────────────────')}`);
}

// ─── Readline helper ──────────────────────────────────────────────────────────
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(question, hidden = false) {
  return new Promise(resolve => {
    if (hidden) {
      // Password: disable echo
      process.stdout.write(`  ${c('gray', question)}`);
      let pass = '';
      const stdin = process.stdin;
      stdin.setRawMode(true);
      stdin.resume();
      stdin.setEncoding('utf8');
      const onData = (ch) => {
        if (ch === '\u0003') { stdin.setRawMode(false); process.exit(); }
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(pass);
        } else if (ch === '\u007f') {
          if (pass.length > 0) { pass = pass.slice(0, -1); process.stdout.write('\b \b'); }
        } else {
          pass += ch;
          process.stdout.write('*');
        }
      };
      stdin.on('data', onData);
    } else {
      rl.question(`  ${c('gray', question)}`, resolve);
    }
  });
}

async function exitWait(code = 1) {
  try {
    if (process.stdin.isRaw) process.stdin.setRawMode(false);
    await ask('\nPress Enter to exit...');
  } catch (_) {}
  process.exit(code);
}

// ─── HTTP Helpers ─────────────────────────────────────────────────────────────
function httpPost(url, body) {
  return new Promise((resolve, reject) => {
    const data   = JSON.stringify(body);
    const parsed = new URL(url);
    const mod    = parsed.protocol === 'https:' ? https : http;
    const opts   = {
      hostname: parsed.hostname,
      port:     parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path:     parsed.pathname + parsed.search,
      method:   'POST',
      headers:  {
        'Content-Type':   'application/json',
        'Content-Length': Buffer.byteLength(data)
      },
      timeout: 10000
    };
    const req = mod.request(opts, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try   { resolve({ status: res.statusCode, data: JSON.parse(body) }); }
        catch  { resolve({ status: res.statusCode, data: { raw: body } }); }
      });
    });
    req.on('error',   reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
    req.write(data);
    req.end();
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod    = parsed.protocol === 'https:' ? https : http;
    mod.get(url, { timeout: 8000 }, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        try   { resolve({ status: res.statusCode, data: JSON.parse(body) }); }
        catch  { resolve({ status: res.statusCode, data: { raw: body } }); }
      });
    }).on('error', reject);
  });
}

// Download a file from URL to disk
function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const mod    = parsed.protocol === 'https:' ? https : http;
    const file   = fs.createWriteStream(dest);

    mod.get(url, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        file.close();
        return downloadFile(res.headers.location, dest).then(resolve).catch(reject);
      }
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let   recv  = 0;
      res.on('data', chunk => {
        recv += chunk.length;
        if (total > 0) {
          const pct = Math.floor(recv / total * 100);
          process.stdout.write(`\r         ↓ ${pct}% (${(recv/1024/1024).toFixed(1)} MB)`);
        }
      });
      res.pipe(file);
      file.on('finish', () => { process.stdout.write('\n'); resolve(); });
      file.on('error', reject);
    }).on('error', reject);
  });
}

// ─── Check server connectivity ────────────────────────────────────────────────
async function checkServer() {
  try {
    const r = await httpGet(`${SERVER_URL}/api/health`);
    return r.status === 200 && r.data.status === 'ok';
  } catch (err) {
    console.error(`\n    [Debug] Health check failed for ${SERVER_URL}: ${err.message}`);
    // Fallback if localhost fails: try 127.0.0.1
    if (SERVER_URL.includes('localhost')) {
      try {
        const fallbackUrl = SERVER_URL.replace('localhost', '127.0.0.1');
        const r2 = await httpGet(`${fallbackUrl}/api/health`);
        return r2.status === 200 && r2.data.status === 'ok';
      } catch (err2) {
        console.error(`    [Debug] Fallback health check failed: ${err2.message}`);
      }
    }
    return false;
  }
}

// ─── Auth flow ────────────────────────────────────────────────────────────────
async function doAuth() {
  console.log();
  info(`Server: ${SERVER_URL}`);
  process.stdout.write(`  ${c('gray', 'Checking server connection...')} `);

  if (!(await checkServer())) {
    process.stdout.write(c('red', '✗\n'));
    console.log();
    fail(`Cannot reach server at: ${SERVER_URL}`);
    info('Make sure the server is deployed and accessible, then try again.');
    await exitWait(1);
  }
  process.stdout.write(c('green', '✓ Online\n'));
  console.log();

  // Username
  const username = (await ask('Enter username: ')).trim().toLowerCase();
  if (username.length < 2) {
    fail('Username must be at least 2 characters.');
    await exitWait(1);
  }

  // Check if user exists
  process.stdout.write(`  ${c('gray', 'Checking account...')} `);
  const checkRes = await httpPost(`${SERVER_URL}/api/auth/check`, { username });
  const exists   = checkRes.data.exists;
  process.stdout.write(exists ? c('yellow', 'Existing user\n') : c('green', 'New user\n'));
  console.log();

  let token, finalUsername;

  if (exists) {
    // Login flow
    info(`Account "${username}" found.`);
    const password = await ask('Enter password: ', true);
    if (!password) { fail('Password cannot be empty.'); await exitWait(1); }

    process.stdout.write(`  ${c('gray', 'Logging in...')} `);
    const loginRes = await httpPost(`${SERVER_URL}/api/auth/login`, { username, password });
    if (loginRes.status !== 200) {
      process.stdout.write(c('red', '✗\n'));
      fail(loginRes.data.error || 'Login failed. Wrong password?');
      await exitWait(1);
    }
    process.stdout.write(c('green', '✓ Logged in!\n'));
    token = loginRes.data.token;
    finalUsername = loginRes.data.username;

  } else {
    // Register flow
    info(`New account: "${username}"`);
    let password, confirm;
    while (true) {
      password = await ask('Set a password (min 4 chars): ', true);
      if (password.length < 4) { warn('Too short, try again.'); continue; }
      confirm  = await ask('Confirm password: ', true);
      if (password !== confirm) { warn("Passwords don't match, try again."); continue; }
      break;
    }

    process.stdout.write(`  ${c('gray', 'Creating account...')} `);
    const regRes = await httpPost(`${SERVER_URL}/api/auth/register`, { username, password });
    if (regRes.status !== 200) {
      process.stdout.write(c('red', '✗\n'));
      fail(regRes.data.error || 'Registration failed.');
      await exitWait(1);
    }
    process.stdout.write(c('green', '✓ Account created!\n'));
    token = regRes.data.token;
    finalUsername = regRes.data.username;
  }

  return { username: finalUsername, token };
}

// ─── Ensure Node.js installed ─────────────────────────────────────────────────
async function ensureNode() {
  // Check if node is available
  try {
    const ver = execSync('node --version', { stdio: 'pipe' }).toString().trim();
    ok(`Node.js ${ver} found`);
    return 'node';
  } catch (_) {}

  // Check common install paths
  const commonPaths = [
    `C:\\Program Files\\nodejs\\node.exe`,
    `C:\\Program Files (x86)\\nodejs\\node.exe`,
    `${INSTALL_DIR}\\node.exe`
  ];
  for (const p of commonPaths) {
    if (fs.existsSync(p)) {
      ok(`Node.js found at ${p}`);
      return p;
    }
  }

  // Need to download Node.js
  warn('Node.js not found — downloading...');
  const nodeUrl  = `https://nodejs.org/dist/v${NODE_VER}/node-v${NODE_VER}-win-x64.zip`;
  const nodeZip  = path.join(os.tmpdir(), 'node.zip');
  const nodeBase = path.join(INSTALL_DIR, 'node');

  info(`Downloading Node.js v${NODE_VER} from nodejs.org...`);
  try {
    await downloadFile(nodeUrl, nodeZip);
  } catch (err) {
    fail(`Download failed: ${err.message}`);
    fail('Please install Node.js manually from https://nodejs.org and re-run setup.');
    await exitWait(1);
  }

  // Extract zip
  info('Extracting...');
  try {
    execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${nodeZip}' -DestinationPath '${nodeBase}' -Force"`, { windowsHide: true });
    fs.unlinkSync(nodeZip);
  } catch (err) {
    fail(`Extraction failed: ${err.message}`);
    await exitWait(1);
  }

  // Find node.exe in extracted folder
  const dirs = fs.readdirSync(nodeBase);
  const nodeDir = path.join(nodeBase, dirs[0]);
  const nodeExe = path.join(nodeDir, 'node.exe');

  if (!fs.existsSync(nodeExe)) {
    fail('Could not find node.exe after extraction.');
    await exitWait(1);
  }

  // Add to system PATH
  try {
    const curPath = execSync(`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('PATH','Machine')"`, { stdio: 'pipe' }).toString().trim();
    if (!curPath.includes(nodeDir)) {
      execSync(`powershell -NoProfile -Command "[Environment]::SetEnvironmentVariable('PATH', '${nodeDir};${curPath}', 'Machine')"`, { windowsHide: true });
    }
  } catch (_) {}

  ok(`Node.js installed at: ${nodeDir}`);
  return nodeExe;
}

// ─── Extract agent files ──────────────────────────────────────────────────────
async function extractAgent(nodeExe) {
  const agentDir = path.join(INSTALL_DIR, 'agent');

  // Create directories
  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(CONFIG_DIR, { recursive: true });

  if (EMBEDDED_FILES && EMBEDDED_FILES.files) {
    // Extract embedded files from base64
    for (const [filename, b64] of Object.entries(EMBEDDED_FILES.files)) {
      const dest = path.join(agentDir, filename);
      fs.writeFileSync(dest, Buffer.from(b64, 'base64'));
    }
    ok(`Agent files extracted to: ${agentDir}`);
  } else {
    warn('Embedded files not found — attempting to copy from local source...');
    // Fallback for dev: try to copy from ../agent
    const srcDir = path.join(__dirname, '..', 'agent');
    if (fs.existsSync(srcDir)) {
      const { copySync } = require('fs-extra');
      copySync(srcDir, agentDir);
      ok('Agent files copied from source');
    } else {
      fail('Agent source files not found. Cannot continue.');
      await exitWait(1);
    }
  }

  // Install npm dependencies for agent
  info('Installing agent dependencies (this may take a minute)...');
  try {
    const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    execSync(`"${nodeExe.replace('node.exe', 'npm.cmd')}" install --production`, {
      cwd: agentDir,
      windowsHide: true,
      timeout: 120000
    });
    ok('Dependencies installed');
  } catch (err) {
    // Try with npm from PATH
    try {
      execSync(`npm install --production`, { cwd: agentDir, windowsHide: true, timeout: 120000 });
      ok('Dependencies installed (via PATH npm)');
    } catch (err2) {
      warn(`npm install had issues: ${err2.message}`);
      warn('The service may not work correctly. Try running npm install manually.');
    }
  }

  return agentDir;
}

// ─── Write config file ────────────────────────────────────────────────────────
function writeConfig(username, token, agentDir) {
  const configPath = path.join(CONFIG_DIR, 'config.json');
  const config = {
    username,
    token,
    serverUrl:   SERVER_URL,
    proxyPort:   PROXY_PORT,
    agentDir,
    installedAt: new Date().toISOString()
  };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  ok(`Config saved: ${configPath}`);
}

// ─── Copy Node.js runtime to ProgramData (so service doesn't need system Node) ─
function copyNodeRuntime(nodeExe) {
  const runtimeDir = path.join(INSTALL_DIR, 'runtime');
  const runtimeNode = path.join(runtimeDir, 'node.exe');
  fs.mkdirSync(runtimeDir, { recursive: true });

  // Resolve the full path of node.exe on the current machine
  let srcNode = nodeExe;
  if (srcNode === 'node') {
    try {
      srcNode = execSync('where node', { stdio: 'pipe' }).toString().trim().split('\n')[0].trim();
    } catch (_) {
      srcNode = null;
    }
  }

  if (srcNode && fs.existsSync(srcNode)) {
    try {
      fs.copyFileSync(srcNode, runtimeNode);
      ok(`Node.js runtime copied to: ${runtimeNode}`);
      return runtimeNode;
    } catch (err) {
      warn(`Could not copy node.exe: ${err.message}`);
    }
  }
  warn('Using system Node.js (node.exe not copied to runtime dir)');
  return nodeExe;
}

// ─── Install HTTPS CA certificate ─────────────────────────────────────────────
// Uses a MINIMAL inline script on a temp port (18877) so it never conflicts
// with the real service port (8877). This must run BEFORE installService().
function installCACert(nodeExe, agentDir) {
  const certDir = path.join(INSTALL_DIR, 'certs');
  const caPath  = path.join(certDir, 'certs', 'ca.pem');
  fs.mkdirSync(path.join(certDir, 'certs'), { recursive: true });

  // If cert already exists, just (re-)install it into the trust store
  if (fs.existsSync(caPath)) {
    try {
      execSync(`certutil -addstore -f ROOT "${caPath}"`, { windowsHide: true, stdio: 'ignore' });
      ok('CA certificate installed into Windows trust store');
      return;
    } catch (err) {
      warn(`certutil failed: ${err.message}`);
      return;
    }
  }

  // Write a minimal self-contained cert-gen script.
  // Uses port 18877 (temp) — never conflicts with the real service port 8877.
  // Does NOT import domainCache.js or connect to the server.
  const TEMP_PORT  = 18877;
  const certDirEsc = certDir.replace(/\\/g, '\\\\');
  const caPathEsc  = caPath.replace(/\\/g, '\\\\');

  const certGenScript = [
    "'use strict';",
    "const Proxy = require('http-mitm-proxy');",
    "const fs    = require('fs');",
    "const path  = require('path');",
    `const CERT_DIR = '${certDirEsc}';`,
    `const CA_PATH  = '${caPathEsc}';`,
    "if (!fs.existsSync(CERT_DIR)) fs.mkdirSync(CERT_DIR, { recursive: true });",
    "const proxy = Proxy();",
    "proxy.use(Proxy.wildcard);",
    "proxy.onError(() => {});",
    `proxy.listen({ port: ${TEMP_PORT}, sslCaDir: CERT_DIR }, (err) => {`,
    "  if (err) { process.exit(1); }",
    "  const deadline = Date.now() + 15000;",
    "  const check = () => {",
    "    if (fs.existsSync(CA_PATH)) { setTimeout(() => process.exit(0), 300); return; }",
    "    if (Date.now() > deadline) { process.exit(1); }",
    "    setTimeout(check, 400);",
    "  };",
    "  setTimeout(check, 800);",
    "});",
  ].join('\n');

  const scriptPath = path.join(agentDir, '_certgen.js');
  try { fs.writeFileSync(scriptPath, certGenScript, 'utf8'); } catch (e) {
    warn(`Could not write cert-gen script: ${e.message}`); return;
  }

  info('Generating HTTPS CA certificate (takes ~5 seconds)...');
  const nodePath = (nodeExe === 'node') ? 'node' : nodeExe;
  try {
    // execSync blocks until the script exits (success or timeout after 25s)
    execSync(`"${nodePath}" "${scriptPath}"`, {
      cwd:         agentDir,
      windowsHide: true,
      timeout:     25000,
      stdio:       'ignore',
      env: { ...process.env, ALLUSERSPROFILE: 'C:\\ProgramData' }
    });
  } catch (_) {
    // Timed out or error — cert may or may not exist, check below
  } finally {
    try { fs.unlinkSync(scriptPath); } catch (_) {}
  }

  if (fs.existsSync(caPath)) {
    try {
      execSync(`certutil -addstore -f ROOT "${caPath}"`, { windowsHide: true, stdio: 'ignore' });
      ok('CA certificate installed into Windows trust store');
    } catch (err) {
      warn(`certutil failed (non-fatal): ${err.message}`);
    }
  } else {
    warn('CA cert generation timed out — HTTPS traffic may show untrusted (non-fatal)');
  }
}

// ─── Install Windows service via node-windows ────────────────────────────────
// node-windows installs a winsw.exe C wrapper that correctly signals the Windows
// Service Control Manager (SCM) so the service moves from START_PENDING → RUNNING.
// Using sc.exe directly causes node to stay in START_PENDING forever.
function installService(nodeExe, agentDir) {
  const runtimeNode = path.join(INSTALL_DIR, 'runtime', 'node.exe');
  const nodePath    = fs.existsSync(runtimeNode) ? runtimeNode
                    : (nodeExe === 'node' ? execSync('where node', { stdio: 'pipe' }).toString().trim().split('\n')[0].trim()
                    : nodeExe);
  const agentIndex  = path.join(agentDir, 'index.js');
  const serviceJs   = path.join(agentDir, 'service.js');

  // ── 1. Stop & delete any existing service ──────────────────────────────────
  try { execSync(`sc.exe stop "${SERVICE_NAME}"`,   { windowsHide: true, stdio: 'ignore' }); } catch (_) {}
  // Give SCM time to stop it
  const waitMs = (ms) => { const end = Date.now() + ms; while (Date.now() < end) {} };
  waitMs(2000);
  try { execSync(`sc.exe delete "${SERVICE_NAME}"`, { windowsHide: true, stdio: 'ignore' }); } catch (_) {}
  waitMs(1000);

  // ── 2. Remove any stale startup-folder .bat that may pop a console ──────────
  const startupDir = path.join(os.homedir(), 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  const staleFile  = path.join(startupDir, 'cro.bat');
  if (fs.existsSync(staleFile)) { try { fs.unlinkSync(staleFile); } catch (_) {} }

  // ── 3. Install via node-windows (proper SCM-compliant service) ───────────────
  try {
    if (!fs.existsSync(serviceJs)) throw new Error('service.js not found in agent dir');
    execSync(`"${nodePath}" "${serviceJs}" install`, {
      cwd:         agentDir,
      windowsHide: true,
      timeout:     60000
    });
    waitMs(3000);
    // node-windows auto-starts after install, but try explicitly just in case
    try { execSync(`sc.exe start "${SERVICE_NAME}"`, { windowsHide: true, stdio: 'ignore' }); } catch (_) {}
    ok(`Windows service "${SERVICE_NAME}" installed via node-windows (proper SCM wrapper)`);
  } catch (err) {
    warn(`node-windows install failed: ${err.message}`);
    warn('Falling back to direct sc.exe registration...');
    // ── Fallback: sc.exe with a large wait hint so SCM doesn't time it out ───
    try {
      execSync(`sc.exe create "${SERVICE_NAME}" binPath= "${nodePath} \"${agentIndex}\"" start= auto DisplayName= "cro"`, { windowsHide: true });
      execSync(`sc.exe description "${SERVICE_NAME}" "HTTP Traffic Monitor"`, { windowsHide: true });
      // Set failure actions: restart after 5s, 10s, 30s
      execSync(`sc.exe failure "${SERVICE_NAME}" reset= 60 actions= restart/5000/restart/10000/restart/30000`, { windowsHide: true });
      execSync(`sc.exe start "${SERVICE_NAME}"`, { windowsHide: true });
      ok(`Windows service "${SERVICE_NAME}" installed via sc.exe fallback`);
    } catch (err2) {
      warn(`sc.exe fallback also failed: ${err2.message}`);
      info('The agent will not auto-start. You can start it manually with:');
      info(`  node "${agentIndex}"`);
    }
  }
}

// ─── Set Windows system proxy ─────────────────────────────────────────────────
function setSystemProxy() {
  const regPath = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  try {
    execSync(`reg add "${regPath}" /v ProxyEnable /t REG_DWORD /d 1 /f`, { windowsHide: true, stdio: 'ignore' });
    execSync(`reg add "${regPath}" /v ProxyServer /t REG_SZ /d "127.0.0.1:${PROXY_PORT}" /f`, { windowsHide: true, stdio: 'ignore' });
    execSync(`reg add "${regPath}" /v ProxyOverride /t REG_SZ /d "localhost;127.*;192.168.*;<local>" /f`, { windowsHide: true, stdio: 'ignore' });
    ok(`System proxy set: 127.0.0.1:${PROXY_PORT}`);
  } catch (err) {
    warn(`Proxy setup failed: ${err.message}`);
  }
}

// ─── Summary ──────────────────────────────────────────────────────────────────
function summary(username) {
  console.log();
  console.log(c('green', '  ╔══════════════════════════════════════════════════════╗'));
  console.log(c('green', '  ║') + c('bold', '     ✓  Installation Complete!                        ') + c('green', '║'));
  console.log(c('green', '  ╚══════════════════════════════════════════════════════╝'));
  console.log();
  console.log(`  ${c('gray', 'Account:')}  ${c('white', username)}`);
  console.log(`  ${c('gray', 'Server:')}   ${c('cyan', SERVER_URL)}`);
  console.log(`  ${c('gray', 'Proxy:')}    ${c('white', `127.0.0.1:${PROXY_PORT}`)}`);
  console.log(`  ${c('gray', 'Service:')}  ${c('white', SERVICE_NAME)}`);
  console.log(`  ${c('gray', 'Files:')}    ${c('white', INSTALL_DIR)}`);
  console.log();

}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  banner();

  const TOTAL_STEPS = 7;

  // ── Step 1: Auth ────────────────────────────────────────────────────────────
  step(1, TOTAL_STEPS, 'Account Setup');
  hr();
  const { username, token } = await doAuth();
  console.log();

  // ── Step 3: Node.js ─────────────────────────────────────────────────────────
  step(3, TOTAL_STEPS, 'Checking Node.js runtime...');
  const nodeExe = await ensureNode();
  console.log();

  // ── Step 4: Extract agent files ─────────────────────────────────────────────
  step(4, TOTAL_STEPS, 'Installing agent files...');
  const agentDir = await extractAgent(nodeExe);
  console.log();

  // ── Step 5: Write config + copy node runtime ─────────────────────────────────
  step(5, TOTAL_STEPS, 'Saving configuration...');
  writeConfig(username, token, agentDir);
  const runtimeNodePath = copyNodeRuntime(nodeExe);
  console.log();

  // ── Step 6: CA cert FIRST (before service, so no port conflict on 8877) ────
  step(6, TOTAL_STEPS, 'Installing HTTPS CA certificate...');
  installCACert(runtimeNodePath, agentDir);
  console.log();

  // ── Step 6b: Windows service (after cert is generated) ───────────────────────
  step(6, TOTAL_STEPS, 'Installing Windows service...');
  installService(runtimeNodePath, agentDir);
  console.log();

  // ── Step 7: System proxy ─────────────────────────────────────────────────────
  step(7, TOTAL_STEPS, 'Configuring system proxy...');
  setSystemProxy();
  console.log();

  // ── Done ─────────────────────────────────────────────────────────────────────
  summary(username);
  await ask('Press Enter to close...');
  rl.close();
  process.exit(0);
}

// ─── Run ──────────────────────────────────────────────────────────────────────
main().catch(err => {
  console.error();
  console.error(c('red', '  [FATAL ERROR]'), err.message);
  console.error();
  exitWait(1);
});
