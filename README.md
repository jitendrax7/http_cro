# HTTP Monitor v2 — Complete System

Windows HTTPS traffic monitor: captures all HTTP/HTTPS requests on a device and sends them to your server.

## Architecture

```
[User's Windows PC]
  HTTPMonitorSetup.exe  ← installer 
    └── Installs:
        ├── Agent service (Node.js MITM proxy, auto-starts with Windows)
        ├── CA certificate  (HTTPS decryption)
        └── System proxy    (127.0.0.1:8877)

[Your Server]
  server/index.js  ← Express + MongoDB
    ├── /api/auth/*     ← agent authentication
    ├── /api/traffic    ← traffic data ingestion
    └── /admin          ← Admin dashboard UI
```

## Quick Start

### 1. Prerequisites

- **MongoDB** running locally or on Atlas
- **Node.js** 18+

### 2. Configure & Start Server

```bash
cd server
cp .env.example .env
# Edit .env: set MONGO_URI and ADMIN_PASSWORD

npm install
node index.js
# → http://localhost:4000
# → Admin: http://localhost:4000/admin  
```

### 3. Build Single EXE Installer

```
# From project root:
build.bat
# → Produces: setup/output/HTTPMonitorSetup.exe
```

### 4. Distribute

Share `HTTPMonitorSetup.exe` with users. They:
1. Double-click it (Windows asks for admin → click Yes)
2. Console opens → enter username
3. If existing user → enter password → login
4. If new user → set a password → register
5. Agent installs silently as Windows service
6. Done — traffic starts flowing to your server

---

## Admin Dashboard

Navigate to `http://YOUR_SERVER/admin`

- **Overview**: total traffic, top hosts, top users, method/status charts
- **Traffic Log**: searchable/filterable table of all captured requests (click any row for full detail: headers, cookies, body)
- **Users**: list of all registered agents with last-seen time

Default admin password: `admin123` (change in `.env`)

---

## What Gets Captured

Per HTTP/HTTPS request:

| Field | Description |
|-------|-------------|
| `url` | Full URL |
| `base_url` | Origin (scheme + host) |
| `endpoint` | Path only |
| `method` | HTTP method |
| `request_headers` | All request headers |
| `request_body` | Parsed body (JSON or URL-encoded) |
| `response_status` | HTTP status code |
| `response_headers` | All response headers |
| `response_body` | Response body (parsed if JSON) |
| `cookies` | Request cookies + Set-Cookie with all attributes |
| `duration_ms` | Request duration |
| `username` | Which agent sent this |

---

## API Reference

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/auth/check` | none | Check if username exists |
| POST | `/api/auth/register` | none | Register new user |
| POST | `/api/auth/login` | none | Login, returns token |
| POST | `/api/traffic` | Bearer token | Submit traffic batch |
| GET | `/api/traffic` | Bearer token | Query own traffic |
| GET | `/api/traffic/stats` | Bearer token | Traffic statistics |
| GET | `/admin` | session | Admin dashboard |
| GET | `/api/health` | none | Server health check |

---

## Service Management (on target machine)

```powershell
# Check service
Get-Service  cro.exe or cro

# Stop monitoring
Stop-Service cro.exe

# Uninstall
node "C:\ProgramData\cro\agent\service.js" uninstall

# Remove system proxy
reg add "HKCU\Software\Microsoft\Windows\CurrentVersion\Internet Settings" /v ProxyEnable /t REG_DWORD /d 0 /f
```

---

## Environment Variables (server/.env)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 4000 | Server port |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/httpmonitor` | MongoDB connection |
| `ADMIN_PASSWORD` | `admin123` | Admin dashboard password |
| `SESSION_SECRET` | (hardcoded) | Session cookie secret |
