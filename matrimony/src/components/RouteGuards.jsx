import { Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  getStoredMember,
  isAdminAuthenticated,
  isMemberAuthenticated,
} from '../utils/auth'

export function MemberProtectedRoute() {
  const location = useLocation()
  if (!isMemberAuthenticated()) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  const member = getStoredMember()
  if (member?.mustChangePassword) {
    return <Navigate to="/change-password" replace />
  }
  return <Outlet />
}

export function ChangePasswordProtectedRoute() {
  const location = useLocation()
  if (!isMemberAuthenticated()) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return <Outlet />
}

export function ProfileProtectedRoute() {
  const location = useLocation()
  if (isAdminAuthenticated()) {
    return <Outlet />
  }
  if (!isMemberAuthenticated()) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  const member = getStoredMember()
  if (member?.mustChangePassword) {
    return <Navigate to="/change-password" replace />
  }
  return <Outlet />
}

export function AdminProtectedRoute() {
  const location = useLocation()
  if (!isAdminAuthenticated()) {
    return <Navigate to="/admin/login" replace state={{ from: location }} />
  }
  return <Outlet />
}

export function AdminIndexRedirect() {
  return (
    <Navigate
      to={isAdminAuthenticated() ? '/admin/dashboard' : '/admin/login'}
      replace
    />
  )
}

export function AdminLoginGuard({ children }) {
  if (isAdminAuthenticated()) {
    return <Navigate to="/admin/dashboard" replace />
  }
  return children
}
