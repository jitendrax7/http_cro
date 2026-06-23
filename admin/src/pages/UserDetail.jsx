import { useEffect, useState, useCallback } from 'react'
import { useParams, Link } from 'react-router-dom'
import api from '../api'
import {
  ChevronLeft, ChevronRight, ChevronDown, Globe, Shield, ShieldCheck,
  ShieldOff, Plus, Trash2, Activity, Clock, AlertCircle, CheckCircle
} from 'lucide-react'

// ─── Helpers ──────────────────────────────────────────────────────────────────
function methodBadge(m) {
  const colors = { GET: 'badge-green', POST: 'badge-blue', PUT: 'badge-yellow',
                   PATCH: 'badge-yellow', DELETE: 'badge-red' }
  return <span className={`badge ${colors[m] || 'badge-gray'}`}>{m}</span>
}

function statusBadge(s) {
  if (!s) return null
  const cls = s < 300 ? 'badge-green' : s < 400 ? 'badge-blue' : s < 500 ? 'badge-yellow' : 'badge-red'
  return <span className={`badge ${cls}`}>{s}</span>
}

function fmtTime(d) {
  if (!d) return '—'
  return new Date(d).toLocaleString()
}

// ─── Domain Manager Panel ─────────────────────────────────────────────────────
function DomainManager({ username, onRefresh }) {
  const [domains, setDomains] = useState([])
  const [newDomain, setNewDomain] = useState('')
  const [adding, setAdding]   = useState(false)
  const [err, setErr]         = useState('')

  const load = useCallback(() => {
    api.get(`/api/domains/${username}`).then(r => setDomains(r.data.domains || []))
  }, [username])

  useEffect(() => { load() }, [load])

  async function add() {
    if (!newDomain.trim()) return
    setAdding(true); setErr('')
    try {
      await api.post(`/api/domains/${username}`, { domain: newDomain.trim() })
      setNewDomain('')
      load(); onRefresh && onRefresh()
    } catch (e) {
      setErr(e?.response?.data?.error || 'Failed to add domain')
    } finally { setAdding(false) }
  }

  async function toggle(d) {
    await api.patch(`/api/domains/${username}/${d._id}`, { enabled: !d.enabled })
    load(); onRefresh && onRefresh()
  }

  async function remove(d) {
    if (!confirm(`Remove ${d.domain}?`)) return
    await api.delete(`/api/domains/${username}/${d._id}`)
    load(); onRefresh && onRefresh()
  }

  return (
    <div className="card space-y-4">
      <h3 className="text-sm font-semibold text-gray-300 flex items-center gap-2">
        <Shield className="w-4 h-4 text-brand-400" /> Allowed Domains
        <span className="badge badge-blue ml-1">{domains.filter(d => d.enabled).length} active</span>
      </h3>

      {/* Add form */}
      <div className="flex gap-2">
        <input className="input flex-1" placeholder="e.g. chatgpt.com"
          value={newDomain} onChange={e => setNewDomain(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && add()} />
        <button onClick={add} disabled={adding} className="btn-primary px-3">
          <Plus className="w-4 h-4" />
        </button>
      </div>
      {err && <p className="text-red-400 text-xs">{err}</p>}

      {/* Domain list */}
      {domains.length === 0 ? (
        <p className="text-gray-600 text-xs">No allowed domains. Add one above to start tracking API calls.</p>
      ) : (
        <div className="space-y-1.5">
          {domains.map(d => (
            <div key={d._id}
              className="flex items-center justify-between px-3 py-2 rounded-lg bg-gray-800/60 group">
              <div className="flex items-center gap-2.5">
                {d.enabled
                  ? <ShieldCheck className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
                  : <ShieldOff   className="w-3.5 h-3.5 text-gray-600 flex-shrink-0" />}
                <span className={`text-sm font-mono ${d.enabled ? 'text-gray-200' : 'text-gray-600 line-through'}`}>
                  {d.domain}
                </span>
              </div>
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => toggle(d)}
                  className="text-xs px-2 py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-300 transition-colors">
                  {d.enabled ? 'Disable' : 'Enable'}
                </button>
                <button onClick={() => remove(d)} className="btn-danger p-1 !px-1">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Domain Tree Item ─────────────────────────────────────────────────────────
function DomainTreeItem({ username, domain }) {
  const [open, setOpen]       = useState(false)
  const [data, setData]       = useState(null)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail]   = useState(null) // selected traffic record

  async function expand() {
    if (open) { setOpen(false); return }
    setOpen(true)
    if (data) return
    setLoading(true)
    try {
      const r = await api.get(`/admin/api/tree/${username}/${domain.rootDomain}`)
      setData(r.data)
    } catch (_) {}
    setLoading(false)
  }

  return (
    <div className="border border-gray-800 rounded-xl overflow-hidden">
      {/* Domain header row */}
      <button onClick={expand}
        className="w-full flex items-center gap-3 px-4 py-3 bg-gray-900 hover:bg-gray-800/80
                   transition-colors text-left group">
        <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${open ? '' : '-rotate-90'}`} />
        <Globe className="w-4 h-4 text-brand-400 flex-shrink-0" />
        <span className="font-medium text-gray-100 font-mono flex-1">{domain.rootDomain}</span>
        <div className="flex items-center gap-2 text-xs">
          {domain.apiHits > 0 && <span className="badge badge-blue">{domain.apiHits} API</span>}
          {domain.visits  > 0 && <span className="badge badge-gray">{domain.visits} visits</span>}
          {domain.isAllowed ? (
            <span className="badge badge-green flex items-center gap-1">
              <CheckCircle className="w-2.5 h-2.5" /> allowed
            </span>
          ) : (
            <span className="badge badge-gray flex items-center gap-1">
              <AlertCircle className="w-2.5 h-2.5" /> not allowed
            </span>
          )}
          <span className="text-gray-600">{fmtTime(domain.lastSeen)}</span>
        </div>
      </button>

      {/* Expanded content */}
      {open && (
        <div className="tree-children border-t border-gray-800 bg-gray-950">
          {loading ? (
            <div className="p-6 flex justify-center">
              <div className="w-5 h-5 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : data ? (
            <div className="p-3 space-y-3">
              {/* Root paths */}
              {data.rootPaths?.length > 0 && (
                <PathGroup username={username} rootDomain={domain.rootDomain}
                  label={`/${domain.rootDomain}`} paths={data.rootPaths} />
              )}
              {/* Subdomains */}
              {data.subdomains?.map(sub => (
                <PathGroup key={sub.subdomain} username={username}
                  rootDomain={domain.rootDomain} subdomain={sub.subdomain}
                  label={sub.subdomain} paths={sub.paths} />
              ))}
              {!data.rootPaths?.length && !data.subdomains?.length && (
                <p className="text-gray-600 text-xs px-2 py-3">No path data available yet</p>
              )}
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}

// ─── Path Group (root or subdomain) ──────────────────────────────────────────
function PathGroup({ username, rootDomain, subdomain, label, paths }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="rounded-lg border border-gray-800/60 overflow-hidden">
      <button onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 bg-gray-900/60 hover:bg-gray-800/60
                   transition-colors text-left text-xs">
        <ChevronDown className={`w-3 h-3 text-gray-600 transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="font-mono text-gray-400 font-medium">{label}</span>
        <span className="badge badge-gray ml-auto">{paths.length} paths</span>
      </button>

      {open && (
        <div className="tree-children divide-y divide-gray-800/40">
          {paths.map((p, i) => (
            <PathRow key={i} username={username} rootDomain={rootDomain}
              subdomain={subdomain} path={p} />
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Individual path row ──────────────────────────────────────────────────────
function PathRow({ username, rootDomain, subdomain, path }) {
  const [open, setOpen]       = useState(false)
  const [records, setRecords] = useState([])
  const [total, setTotal]     = useState(0)
  const [loading, setLoading] = useState(false)
  const [skip, setSkip]       = useState(0)
  const LIMIT = 20

  async function expand() {
    if (open) { setOpen(false); return }
    setOpen(true)
    if (records.length) return
    loadRecords(0)
  }

  async function loadRecords(s) {
    setLoading(true)
    try {
      const params = {
        username, rootDomain,
        path: path.path,
        type: path.isApiCall ? 'api' : 'visit',
        limit: LIMIT, skip: s
      }
      if (subdomain) params.subdomain = subdomain
      const r = await api.get('/admin/api/traffic', { params })
      if (s === 0) setRecords(r.data.rows || [])
      else setRecords(prev => [...prev, ...(r.data.rows || [])])
      setTotal(r.data.total || 0)
      setSkip(s)
    } catch (_) {}
    setLoading(false)
  }

  return (
    <div>
      {path.isApiCall ? (
        // ── API path: expandable, loads individual records ─────────────────────
        <>
          <button onClick={expand}
            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/40
                       transition-colors text-left text-xs group">
            <ChevronDown className={`w-3 h-3 text-gray-700 transition-transform flex-shrink-0
                         ${open ? '' : '-rotate-90'}`} />
            {methodBadge(path.method)}
            <span className="font-mono text-gray-300 flex-1 truncate">{path.path}</span>
            <span className="text-gray-600">{path.hits} hits</span>
            <Activity className="w-3 h-3 text-blue-400 flex-shrink-0" />
            <span className="text-gray-700 text-xs">{fmtTime(path.lastSeen)}</span>
          </button>

          {open && (
            <div className="tree-children bg-gray-950/50 px-4 py-2 space-y-1.5 border-t border-gray-800/40">
              {records.map(r => <TrafficRow key={r._id} record={r} isApi={true} />)}
              {loading && (
                <div className="flex justify-center py-2">
                  <div className="w-4 h-4 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
                </div>
              )}
              {!loading && skip + LIMIT < total && (
                <button onClick={() => loadRecords(skip + LIMIT)}
                  className="btn-ghost text-xs w-full justify-center py-1.5">
                  Load more ({total - skip - records.length} remaining)
                </button>
              )}
              {!loading && records.length === 0 && (
                <p className="text-gray-700 text-xs py-2">No records found</p>
              )}
            </div>
          )}
        </>
      ) : (
        // ── Visit: inline info, no sub-records (one doc per domain) ───────────
        <>
          <button onClick={() => setOpen(v => !v)}
            className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-gray-800/40
                       transition-colors text-left text-xs">
            <ChevronDown className={`w-3 h-3 text-gray-700 transition-transform flex-shrink-0
                         ${open ? '' : '-rotate-90'}`} />
            <Globe className="w-3 h-3 text-gray-600 flex-shrink-0" />
            <span className="font-mono text-gray-400 flex-1 truncate">
              {path.lastUrl || path.path || '/'}
            </span>
            <span className="badge badge-gray">{path.hits} visits</span>
            <span className="text-gray-700 text-xs">{fmtTime(path.lastSeen)}</span>
          </button>

          {open && (
            <div className="tree-children border-t border-gray-800/40 px-4 py-2.5 space-y-1.5 bg-gray-950/50">
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                <span className="text-gray-500">
                  First seen: <span className="text-gray-300 font-mono">{fmtTime(path.firstSeen)}</span>
                </span>
                <span className="text-gray-500">
                  Last seen: <span className="text-gray-300 font-mono">{fmtTime(path.lastSeen)}</span>
                </span>
                <span className="text-gray-500">
                  Total visits: <span className="badge badge-gray ml-1">{path.hits}</span>
                </span>
              </div>
              {path.lastUrl && (
                <p className="text-xs text-gray-600 font-mono truncate">{path.lastUrl}</p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

// ─── Single traffic/visit record row ─────────────────────────────────────────
function TrafficRow({ record, isApi }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="rounded-lg border border-gray-800/40 overflow-hidden">
      <button onClick={() => setOpen(v => !v)}
        className="w-full flex items-center gap-3 px-3 py-2 text-xs hover:bg-gray-800/30
                   transition-colors text-left">
        <span className="text-gray-600 font-mono w-36 flex-shrink-0 truncate">
          {fmtTime(isApi ? record.capturedAt : record.lastSeen)}
        </span>
        {statusBadge(record.responseStatus)}
        <span className="text-gray-500 font-mono flex-1 truncate">{record.path}</span>
        <span className="text-gray-700">{record.durationMs}ms</span>
        <ChevronDown className={`w-3 h-3 text-gray-700 flex-shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>

      {open && isApi && (
        <div className="tree-children border-t border-gray-800/40 px-3 py-3 space-y-3">
          {record.requestBody && (
            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1">Request Body</p>
              <pre className="text-xs text-gray-300 bg-gray-900 rounded-lg p-3 overflow-x-auto font-mono max-h-40">
                {JSON.stringify(record.requestBody, null, 2)}
              </pre>
            </div>
          )}
          {record.responseBody && (
            <div>
              <p className="text-xs font-semibold text-gray-500 mb-1">Response Body</p>
              <pre className="text-xs text-gray-300 bg-gray-900 rounded-lg p-3 overflow-x-auto font-mono max-h-40">
                {JSON.stringify(record.responseBody, null, 2)}
              </pre>
            </div>
          )}
          {!record.requestBody && !record.responseBody && (
            <p className="text-xs text-gray-700">No body data stored</p>
          )}
        </div>
      )}
      {open && !isApi && (
        <div className="tree-children border-t border-gray-800/40 px-3 py-2.5 space-y-2">
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <span className="text-gray-500">
              First seen: <span className="text-gray-300 font-mono">{fmtTime(record.firstSeen)}</span>
            </span>
            <span className="text-gray-500">
              Last seen:  <span className="text-gray-300 font-mono">{fmtTime(record.lastSeen)}</span>
            </span>
            <span className="text-gray-500">
              Total visits: <span className="badge badge-gray ml-1">{record.visitCount ?? 1}</span>
            </span>
          </div>
          <p className="text-xs text-gray-600 font-mono truncate">{record.url}</p>
        </div>
      )}
    </div>
  )
}

// ─── Main UserDetail Page ─────────────────────────────────────────────────────
export default function UserDetail() {
  const { username } = useParams()
  const [treeData, setTreeData] = useState(null)
  const [loading, setLoading]   = useState(true)
  const [tab, setTab]           = useState('tree') // 'tree' | 'domains'
  const [refresh, setRefresh]   = useState(0)

  const load = useCallback(() => {
    setLoading(true)
    api.get(`/admin/api/tree/${username}`)
      .then(r => setTreeData(r.data))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [username, refresh])

  useEffect(() => { load() }, [load])

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link to="/users" className="text-gray-500 hover:text-gray-300 transition-colors">
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-brand-600/25 flex items-center justify-center">
            <span className="text-lg font-bold text-brand-400">{username[0].toUpperCase()}</span>
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">{username}</h1>
            <p className="text-gray-500 text-sm">
              {treeData?.domains?.length ?? 0} domains tracked
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-gray-900 border border-gray-800 rounded-xl p-1 w-fit">
        {[
          { key: 'tree',    icon: Activity, label: 'Activity Tree' },
          { key: 'domains', icon: Shield,   label: 'Allowed Domains' },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all
              ${tab === t.key
                ? 'bg-brand-600/20 text-brand-400'
                : 'text-gray-500 hover:text-gray-300'}`}>
            <t.icon className="w-3.5 h-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {/* Domains tab */}
      {tab === 'domains' && (
        <DomainManager username={username} onRefresh={() => setRefresh(r => r + 1)} />
      )}

      {/* Tree tab */}
      {tab === 'tree' && (
        <div className="space-y-3">
          {loading ? (
            <div className="flex items-center justify-center h-48">
              <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : !treeData?.domains?.length ? (
            <div className="card text-center py-12">
              <Globe className="w-10 h-10 text-gray-700 mx-auto mb-3" />
              <p className="text-gray-500 font-medium">No activity recorded yet</p>
              <p className="text-gray-600 text-sm mt-1">
                Make sure the agent is running and add allowed domains in the Domains tab
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <p className="text-xs text-gray-500">
                  Click a domain to expand its paths and traffic records
                </p>
                <div className="flex items-center gap-3 text-xs">
                  <span className="flex items-center gap-1 text-gray-500">
                    <span className="badge badge-blue">N</span> API calls
                  </span>
                  <span className="flex items-center gap-1 text-gray-500">
                    <span className="badge badge-gray">N</span> page visits
                  </span>
                </div>
              </div>
              {treeData.domains.map(d => (
                <DomainTreeItem key={d.rootDomain} username={username} domain={d} />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
