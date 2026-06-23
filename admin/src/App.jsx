import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Login    from './pages/Login'
import Layout   from './components/Layout'
import Dashboard from './pages/Dashboard'
import Users    from './pages/Users'
import UserDetail from './pages/UserDetail'
import Traffic  from './pages/Traffic'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard"      element={<Dashboard />} />
          <Route path="users"          element={<Users />} />
          <Route path="users/:username" element={<UserDetail />} />
          <Route path="traffic"        element={<Traffic />} />
          <Route path="*"             element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
