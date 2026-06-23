import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import api from '../api'
import { Users as UsersIcon, ChevronRight, Activity, Globe, Shield } from 'lucide-react'

function timeAgo(d) {
  if (!d) return 'never'
  const s = Math.floor((Date.now() - new Date(d)) / 1000)
  if (s < 60)    return `${s}s ago`
  if (s < 3600)  return `${Math.floor(s/60)}m ago`
  if (s < 86400) return `${Math.floor(s/3600)}h ago`
  return `${Math.floor(s/86400)}d ago`
}

export default function Users() {
  const [users, setUsers]   = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/admin/api/users')
      .then(r => setUsers(r.data.users || []))
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  if (loading) return (
    <div className="flex items-center justify-center h-48">
      <div className="w-6 h-6 border-2 border-brand-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <UsersIcon className="w-5 h-5 text-brand-400" /> Users
          </h1>
          <p className="text-gray-500 text-sm mt-0.5">{users.length} registered agent accounts</p>
        </div>
      </div>

      <div className="card p-0 overflow-hidden">
        {users.length === 0 ? (
          <div className="p-8 text-center text-gray-600">No users yet</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-800 bg-gray-900/60">
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">User</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">API Calls</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">Visits</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">Domains</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase tracking-wider">Last Seen</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u._id} className="table-row">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-brand-600/25 flex items-center justify-center flex-shrink-0">
                        <span className="text-sm font-bold text-brand-400">
                          {u.username[0].toUpperCase()}
                        </span>
                      </div>
                      <div>
                        <p className="font-medium text-gray-100">{u.username}</p>
                        <p className="text-xs text-gray-600">
                          Joined {new Date(u.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="badge badge-blue">{u.trafficCount ?? 0}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="badge badge-gray">{u.visitCount ?? 0}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="flex items-center justify-end gap-1 text-gray-400">
                      <Shield className="w-3 h-3" />
                      {u.domainCount ?? 0}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-gray-500 text-xs">
                    {timeAgo(u.lastSeen)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link to={`/users/${u.username}`}
                      className="text-gray-600 hover:text-brand-400 transition-colors">
                      <ChevronRight className="w-4 h-4" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
