import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, ArrowLeft } from 'lucide-react'
import { API_BASE } from '../config/api'
import { useNotification } from '../context/NotificationContext'
import { ADMIN_TOKEN_KEY, ADMIN_USER_KEY } from '../utils/auth'

const gothamStylesheet = import.meta.env.VITE_ADMIN_GOTHAM_STYLESHEET?.trim()

export default function AdminLoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const { addNotification } = useNotification()

  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState(
    location.state?.sessionMessage || ''
  )
  const [isLoggingIn, setIsLoggingIn] = useState(false)

  useEffect(() => {
    if (!gothamStylesheet) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = gothamStylesheet
    document.head.append(link)
    return () => link.remove()
  }, [])

  const handleLogin = async (e) => {
    e.preventDefault()
    setLoginError('')
    setIsLoggingIn(true)
    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok && data?.error) throw new Error(data.error)
      if (!res.ok || !data?.token || !data?.admin) {
        throw new Error('The sign-in service is unavailable. Please try again later.')
      }

      localStorage.setItem(ADMIN_TOKEN_KEY, data.token)
      localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(data.admin))
      addNotification(
        'Welcome Back',
        'Administrator session authenticated successfully.',
        'verified'
      )
      const destination = location.state?.from?.pathname
      const target =
        destination && destination.startsWith('/admin') && destination !== '/admin/login'
          ? destination
          : '/admin/dashboard'
      navigate(target, { replace: true })
    } catch (err) {
      setLoginError(
        err instanceof TypeError
          ? 'Could not reach the sign-in service. Please try again later.'
          : err.message
      )
    } finally {
      setIsLoggingIn(false)
    }
  }

  return (
    <div className="min-h-screen bg-[var(--admin-surface)] flex flex-col justify-center items-center p-4 admin-page">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-[var(--admin-border)] p-5 sm:p-8">
        <div className="text-center mb-6">
          <img
            src="/hero/logo/KERALA KALYANS MATRIMONY LOGO-02.png"
            alt="Kerala Kalyans Matrimony"
            className="h-12 w-auto mx-auto object-contain mb-3"
          />
          <h1 className="text-2xl sm:text-3xl text-[var(--admin-gold-ink)]">
            Kerala Kalyans Admin
          </h1>
          <p className="text-xs tracking-[2px] font-semibold text-[var(--admin-gold-text)] mt-1">
            PORTAL CONTROL PANEL
          </p>
        </div>

        {loginError && (
          <div className="mb-4 rounded-lg bg-[var(--admin-surface)] border border-[var(--admin-border)] p-3 text-xs text-[var(--admin-gold-text)] flex items-center gap-2">
            <AlertCircle size={16} className="flex-shrink-0" />
            <span>{loginError}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs text-[var(--admin-gold-ink)] mb-1">
              Admin Email
            </label>
            <input
              type="email"
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--admin-border)] text-sm focus:outline-none focus:border-[var(--admin-gold-ink)] focus:ring-1 focus:ring-[var(--admin-gold-ink)]"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--admin-gold-ink)] mb-1">
              Password
            </label>
            <input
              type="password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 rounded-lg border border-[var(--admin-border)] text-sm focus:outline-none focus:border-[var(--admin-gold-ink)] focus:ring-1 focus:ring-[var(--admin-gold-ink)]"
            />
          </div>

          <button
            type="submit"
            disabled={isLoggingIn}
            className="w-full mt-2 py-3 rounded-lg bg-[var(--admin-gold)] hover:bg-[var(--admin-gold-hover)] text-[var(--admin-gold-ink)] font-semibold text-sm transition shadow-md cursor-pointer disabled:opacity-50"
          >
            {isLoggingIn ? 'Verifying Credentials...' : 'Sign In to Admin Panel'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[var(--admin-border)] flex items-center justify-end text-xs">
          <Link
            to="/"
            className="text-[var(--admin-gold-ink)] hover:underline flex items-center gap-1 font-semibold"
          >
            <ArrowLeft size={14} /> Back to Site
          </Link>
        </div>
      </div>
    </div>
  )
}
