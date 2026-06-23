import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Users, Activity, LogOut, ShieldCheck, Menu, X } from 'lucide-react'
import { useState } from 'react'
import api from '../api'

const NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/users',     icon: Users,           label: 'Users' },
  { to: '/traffic',   icon: Activity,        label: 'Traffic' },
]

export default function Layout() {
  const nav = useNavigate()
  const [open, setOpen] = useState(false)

  async function logout() {
    try { await api.get('/admin/logout') } catch (_) {}
    nav('/login')
  }

  const Sidebar = () => (
    <aside className="flex flex-col h-full w-56 bg-gray-900 border-r border-gray-800 py-5 px-3">
      {/* Brand */}
      <div className="flex items-center gap-3 px-2 mb-8">
        <div className="w-8 h-8 rounded-lg bg-brand-600 flex items-center justify-center flex-shrink-0">
          <ShieldCheck className="w-4 h-4 text-white" />
        </div>
        <div>
          <p className="text-sm font-semibold text-white leading-none">HTTP Monitor</p>
          <p className="text-xs text-gray-500 mt-0.5">Admin Panel</p>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 space-y-0.5">
        {NAV.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} onClick={() => setOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all
               ${isActive
                 ? 'bg-brand-600/20 text-brand-400'
                 : 'text-gray-400 hover:text-gray-200 hover:bg-gray-800'}`
            }>
            <Icon className="w-4 h-4 flex-shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>

      {/* Logout */}
      <button onClick={logout}
        className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium
                   text-gray-500 hover:text-red-400 hover:bg-red-500/10 transition-all mt-2">
        <LogOut className="w-4 h-4" />
        Logout
      </button>
    </aside>
  )

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Desktop sidebar */}
      <div className="hidden md:flex">
        <Sidebar />
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <div className="relative z-50 w-56">
            <Sidebar />
          </div>
        </div>
      )}

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Mobile topbar */}
        <div className="md:hidden flex items-center justify-between px-4 py-3
                        bg-gray-900 border-b border-gray-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-400" />
            <span className="font-semibold text-sm text-white">HTTP Monitor</span>
          </div>
          <button onClick={() => setOpen(v => !v)} className="text-gray-400 hover:text-white">
            {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 bg-gray-950">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
