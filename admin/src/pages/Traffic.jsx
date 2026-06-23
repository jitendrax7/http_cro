import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import api from '../api'
import { Activity, Search, X, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'

function methodBadge(m) {
  const colors = { GET: 'badge-green', POST: 'badge-blue', PUT: 'badge-yellow',
                   PATCH: 'badge-yellow', DELETE: 'badge-red' }
  return <span className={`badge ${colors[m] || 'badge-gray'}`}>{m}</span>
}

function statusBadge(s) {
  if (!s) return <span className="badge badge-gray">—</span>
  const cls = s < 300 ? 'badge-green' : s < 400 ? 'badge-blue' : s < 500 ? 'badge-yellow' : 'badge-red'
  return <span className={`badge ${cls}`}>{s}</span>
}

function fmtTime(d) {
  if (!d) return '—'
  return new Date(d).toLocaleString()
}

const LIMIT = 50

export default function Traffic() {
  const [rows, setRows]     = useState([])
  const [total, setTotal]   = useState(0)
  const [skip, setSkip]     = useState(0)
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState(null)

  const [filters, setFilters] = useState({
    username: '', rootDomain: '', method: '',
    status: '', date: '', type: 'api'
  })

  const load = useCallback(async (s = 0) => {
    setLoading(true)
    try {
      const params = { limit: LIMIT, skip: s, ...filters }
      // Remove empty params
      Object.keys(params).forEach(k => { if (!params[k]) delete params[k] })
      const r = await api.get('/admin/api/traffic', { params })
      setRows(r.data.rows || [])
      setTotal(r.data.total || 0)
      setSkip(s)
    } catch (_) {}
    setLoading(false)
  }, [filters])

  useEffect(() => { load(0) }, [load])

  function setFilter(k, v) {
    setFilters(f => ({ ...f, [k]: v }))
  }

  function clearFilters() {
    setFilters({ username: '', rootDomain: '', method: '', status: '', date: '', type: 'api' })
  }

  const hasFilters = Object.entries(filters).some(([k, v]) => k !== 'type' && v)

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-brand-400" /> Traffic Explorer
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">{total.toLocaleString()} records</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card p-4 space-y-3">
        {/* Type toggle */}
        <div className="flex gap-1 bg-gray-800 rounded-lg p-1 w-fit">
          {[['api', 'API Calls'], ['visit', 'Page Visits']].map(([v, l]) => (
            <button key={v} onClick={() => setFilter('type', v)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all
                ${filters.type === v ? 'bg-brand-600/30 text-brand-300' : 'text-gray-500 hover:text-gray-300'}`}>
              {l}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          <input className="input text-xs" placeholder="Username"
            value={filters.username} onChange={e => setFilter('username', e.target.value)} />
          <input className="input text-xs" placeholder="Domain (e.g. chatgpt.com)"
            value={filters.rootDomain} onChange={e => setFilter('rootDomain', e.target.value)} />
          <select className="input text-xs"
            value={filters.method} onChange={e => setFilter('method', e.target.value)}>
            <option value="">All Methods</option>
            {['GET','POST','PUT','PATCH','DELETE'].map(m => (
              <option key={m}>{m}</option>
            ))}
          </select>
          <input className="input text-xs" placeholder="Status (e.g. 200)"
            value={filters.status} onChange={e => setFilter('status', e.target.value)} />
          <input className="input text-xs" type="date"
            value={filters.date} onChange={e => setFilter('date', e.target.value)} />
        </div>

        <div className="flex items-center gap-2">
          <button onClick={() => load(0)} className="btn-primary text-xs px-3 py-1.5">
            <Search className="w-3.5 h-3.5" /> Search
          </button>
          {hasFilters && (
            <button onClick={clearFilters} className="btn-ghost text-xs px-3 py-1.5">
              <X className="w-3.5 h-3.5" /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        {loading ? (
          <div className="flex justify-center py-16">
            <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <div className="py-16 text-center text-gray-600">No records found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-800 bg-gray-900/60 text-left">
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Time</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">User</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Domain</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Method</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Path</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Status</th>
                  <th className="px-4 py-3 text-gray-500 font-semibold uppercase tracking-wider">Duration</th>
                  <th className="w-10 px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r._id} className={`table-row cursor-pointer ${selected?._id === r._id ? 'bg-brand-900/20' : ''}`}
                      onClick={() => setSelected(selected?._id === r._id ? null : r)}>
                    <td className="px-4 py-2.5 text-gray-500 font-mono whitespace-nowrap">{fmtTime(r.capturedAt)}</td>
                    <td className="px-4 py-2.5">
                      <Link to={`/users/${r.username}`} onClick={e => e.stopPropagation()}
                        className="text-brand-400 hover:text-brand-300 font-medium">{r.username}</Link>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-gray-300">{r.rootDomain}</td>
                    <td className="px-4 py-2.5">{methodBadge(r.method)}</td>
                    <td className="px-4 py-2.5 font-mono text-gray-400 max-w-xs truncate">{r.path}</td>
                    <td className="px-4 py-2.5">{statusBadge(r.responseStatus)}</td>
                    <td className="px-4 py-2.5 text-gray-600">{r.durationMs}ms</td>
                    <td className="px-4 py-2.5">
                      <Link to={`/users/${r.username}`} onClick={e => e.stopPropagation()}
                        className="text-gray-700 hover:text-gray-400">
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Inline detail panel */}
        {selected && filters.type === 'api' && (
          <div className="border-t border-gray-800 p-4 bg-gray-950 space-y-3 animate-pulse-none">
            <div className="flex items-center justify-between mb-2">
              <p className="text-sm font-semibold text-gray-300">Record Detail</p>
              <button onClick={() => setSelected(null)} className="text-gray-600 hover:text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-gray-600 mb-1 font-semibold uppercase tracking-wider">Request Body</p>
                <pre className="bg-gray-900 rounded-lg p-3 overflow-auto max-h-48 font-mono text-gray-300">
                  {selected.requestBody ? JSON.stringify(selected.requestBody, null, 2) : '(empty)'}
                </pre>
              </div>
              <div>
                <p className="text-gray-600 mb-1 font-semibold uppercase tracking-wider">Response Body</p>
                <pre className="bg-gray-900 rounded-lg p-3 overflow-auto max-h-48 font-mono text-gray-300">
                  {selected.responseBody ? JSON.stringify(selected.responseBody, null, 2) : '(empty)'}
                </pre>
              </div>
            </div>
            <p className="text-xs text-gray-700 font-mono">{selected.url}</p>
          </div>
        )}
      </div>

      {/* Pagination */}
      {total > LIMIT && (
        <div className="flex items-center justify-between text-xs text-gray-500">
          <span>Showing {skip + 1}–{Math.min(skip + rows.length, total)} of {total.toLocaleString()}</span>
          <div className="flex gap-1">
            <button onClick={() => load(Math.max(0, skip - LIMIT))} disabled={skip === 0}
              className="btn-ghost px-2 py-1 disabled:opacity-30">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button onClick={() => load(skip + LIMIT)} disabled={skip + LIMIT >= total}
              className="btn-ghost px-2 py-1 disabled:opacity-30">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
