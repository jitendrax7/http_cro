import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../api'
import { Activity, Users, Globe, TrendingUp, Clock } from 'lucide-react'

function StatCard({ icon: Icon, label, value, color = 'blue' }) {
  const colors = {
    blue:   'bg-blue-500/10 text-blue-400',
    green:  'bg-green-500/10 text-green-400',
    purple: 'bg-purple-500/10 text-purple-400',
    orange: 'bg-orange-500/10 text-orange-400',
  }
  return (
    <div className="card flex items-center gap-4">
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0 ${colors[color]}`}>
        <Icon className="w-5 h-5" />
      </div>
      <div>
        <p className="text-xs text-gray-500 font-medium">{label}</p>
        <p className="text-2xl font-bold text-white mt-0.5">{value ?? '—'}</p>
      </div>
    </div>
  )
}

function fmt(d) {
  if (!d) return '—'
  const dt = new Date(d)
  return dt.toLocaleString()
}

export default function Dashboard() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/admin/api/stats')
      .then(r => setStats(r.data))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-48">
      <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="space-y-6 max-w-6xl">
      <div>
        <h1 className="text-xl font-bold text-white">Dashboard</h1>
        <p className="text-gray-500 text-sm mt-0.5">Overview of monitoring activity</p>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={Activity} label="API Records"  value={stats?.totalTraffic?.toLocaleString()} color="blue" />
        <StatCard icon={Globe}    label="Page Visits"  value={stats?.totalVisits?.toLocaleString()}  color="green" />
        <StatCard icon={Users}    label="Users"        value={stats?.totalUsers}                      color="purple" />
        <StatCard icon={TrendingUp} label="Top Domain" value={stats?.topDomains?.[0]?._id || '—'}   color="orange" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Top domains */}
        <div className="card">
          <h2 className="text-sm font-semibold text-gray-300 mb-4 flex items-center gap-2">
            <Globe className="w-4 h-4 text-brand-400" /> Top Tracked Domains
          </h2>
          {!stats?.topDomains?.length ? (
            <p className="text-gray-600 text-sm">No API traffic yet</p>
          ) : (
            <div className="space-y-2">
              {stats.topDomains.map((d, i) => (
                <div key={d._id} className="flex items-center gap-3">
                  <span className="text-xs text-gray-600 w-4">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-200 font-medium truncate">{d._id || '(unknown)'}</p>
                    <div className="h-1 bg-gray-800 rounded-full mt-1.5 overflow-hidden">
                      <div className="h-full bg-brand-500 rounded-full"
                           style={{ width: `${Math.min(100, (d.count / (stats.topDomains[0]?.count || 1)) * 100)}%` }} />
                    </div>
                  </div>
                  <span className="text-xs text-gray-500 flex-shrink-0">{d.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent users */}
        <div className="card">
          <h2 className="text-sm font-semibold text-gray-300 mb-4 flex items-center gap-2">
            <Clock className="w-4 h-4 text-brand-400" /> Recently Active Users
          </h2>
          {!stats?.recentUsers?.length ? (
            <p className="text-gray-600 text-sm">No users yet</p>
          ) : (
            <div className="space-y-2">
              {stats.recentUsers.map(u => (
                <Link key={u._id} to={`/users/${u.username}`}
                  className="flex items-center justify-between py-2 px-2 rounded-lg
                             hover:bg-gray-800/60 transition-colors group">
                  <div className="flex items-center gap-3">
                    <div className="w-7 h-7 rounded-full bg-brand-600/30 flex items-center justify-center">
                      <span className="text-xs font-semibold text-brand-400">
                        {u.username[0].toUpperCase()}
                      </span>
                    </div>
                    <span className="text-sm text-gray-200 group-hover:text-white font-medium">
                      {u.username}
                    </span>
                  </div>
                  <span className="text-xs text-gray-600">{fmt(u.lastSeen)}</span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
