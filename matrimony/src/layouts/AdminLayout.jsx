import { useState, useCallback, useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Bell,
  Heart,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Settings,
  Users,
  X,
  UserPlus,
} from 'lucide-react'
import { useNotification } from '../context/NotificationContext'
import { clearAdminSession, getStoredAdmin } from '../utils/auth'

const gothamStylesheet = import.meta.env.VITE_ADMIN_GOTHAM_STYLESHEET?.trim()

export default function AdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const { unreadCount } = useNotification()
  const [adminUser] = useState(() => getStoredAdmin())
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [badgeCounts, setBadgeCounts] = useState({
    profiles: undefined,
    inquiries: undefined,
    happyCouples: undefined,
  })
  const [openContactHandler, setOpenContactHandler] = useState(null)

  useEffect(() => {
    if (!gothamStylesheet) return
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = gothamStylesheet
    document.head.append(link)
    return () => link.remove()
  }, [])

  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname])

  const handleLogout = useCallback(() => {
    clearAdminSession()
    navigate('/admin/login', { replace: true })
  }, [navigate])

  const registerContactOpener = useCallback((fn) => {
    setOpenContactHandler(() => fn)
  }, [])

  const navItems = [
    {
      to: '/admin/dashboard',
      matchPaths: ['/admin/dashboard', '/admin/profiles'],
      label: 'Profiles',
      icon: Users,
      count: badgeCounts.profiles,
    },
    {
      to: '/admin/whatsapp',
      matchPaths: ['/admin/whatsapp'],
      label: 'WhatsApp Follow-ups',
      icon: MessageSquare,
    },
    {
      to: '/admin/inquiries',
      matchPaths: ['/admin/inquiries'],
      label: 'Leads',
      icon: UserPlus,
      count: badgeCounts.inquiries,
      isBadge: true,
    },
    {
      to: '/admin/notifications',
      matchPaths: ['/admin/notifications'],
      label: 'Notifications',
      icon: Bell,
      count: unreadCount,
      isBadge: true,
    },
    {
      to: '/admin/settings',
      matchPaths: ['/admin/settings'],
      label: 'Stats Control',
      icon: Settings,
    },
    {
      to: '/admin/happy-couples',
      matchPaths: ['/admin/happy-couples'],
      label: 'Happy Couples',
      icon: Heart,
      count: badgeCounts.happyCouples,
    },
  ]

  const isNavActive = (item) => item.matchPaths.includes(location.pathname)

  const sidebarContent = (
    <nav aria-label="Admin sidebar navigation" className="flex flex-col gap-1.5 p-3">
      {navItems.map((item) => {
        const Icon = item.icon
        const active = isNavActive(item)
        return (
          <NavLink
            key={item.to}
            to={item.to}
            className={`admin-tab flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs transition ${
              active
                ? 'bg-[var(--admin-gold-strong)] text-white shadow-md'
                : 'bg-white text-[var(--admin-gold-text)] hover:bg-[var(--admin-surface)] border border-[var(--admin-border)]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Icon size={15} className="shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            {item.count !== undefined && (
              <span
                className={`shrink-0 text-[11px] px-1.5 py-0.2 rounded-full font-bold ${
                  active
                    ? 'bg-white/25 text-white'
                    : item.isBadge && item.count > 0
                      ? 'bg-[var(--admin-gold-strong)] text-white'
                      : 'bg-[var(--admin-surface)] text-[var(--admin-gold-ink)]'
                }`}
              >
                {item.count}
              </span>
            )}
          </NavLink>
        )
      })}

      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setSidebarOpen(false)
          openContactHandler?.()
        }}
        className="admin-tab mt-1 flex items-center gap-2 rounded-lg border border-[var(--admin-border)] bg-white px-3 py-2.5 text-xs text-[var(--admin-gold-text)] transition hover:bg-[var(--admin-surface)] cursor-pointer"
      >
        <Phone size={15} className="shrink-0" />
        <span>Contact</span>
      </button>
    </nav>
  )

  return (
    <div className="min-h-screen bg-[var(--admin-canvas)] text-[var(--admin-gold-ink)] admin-page">
      {/* Independent Admin Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--admin-border)] bg-white text-[var(--admin-gold-ink)] shadow-sm">
        <div className="mx-auto max-w-[1600px] px-2.5 sm:px-6 py-2.5 sm:py-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] text-[var(--admin-gold-ink)] cursor-pointer"
              aria-label="Toggle admin navigation"
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <img
              src="/hero/logo/KERALA KALYANS MATRIMONY LOGO-02.png"
              alt="Kerala Kalyans Matrimony"
              className="h-8 sm:h-9 w-auto object-contain bg-white rounded-md p-1 flex-shrink-0"
            />
            <div className="min-w-0">
              <h2 className="text-base sm:text-xl leading-tight truncate">
                Kerala Kalyans
              </h2>
              <p className="text-[10px] sm:text-[11px] tracking-[1.5px] sm:tracking-[2px] text-[var(--admin-gold-text)] font-semibold truncate">
                ADMIN CONSOLE
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 text-xs flex-shrink-0">
            <div className="hidden md:block text-right">
              <p className="font-semibold truncate max-w-[140px]">
                {adminUser?.name || 'Administrator'}
              </p>
              <p className="text-[12px] text-[var(--admin-gold-text)] truncate max-w-[160px]">
                {adminUser?.email}
              </p>
            </div>

            <Link
              to="/admin/notifications"
              className={`relative flex items-center gap-1 px-2.5 py-1.5 rounded-md transition font-semibold ${
                location.pathname === '/admin/notifications'
                  ? 'bg-[var(--admin-gold)] text-[var(--admin-gold-ink)]'
                  : 'bg-[var(--admin-surface)] hover:bg-[var(--admin-gold-light)] text-[var(--admin-gold-ink)]'
              }`}
              title="Notifications Center"
            >
              <Bell size={15} />
              <span className="hidden md:inline">Notifications</span>
              {unreadCount > 0 && (
                <span className="flex h-4 min-w-4 px-1 items-center justify-center rounded-full bg-[var(--admin-gold-strong)] text-[11px] font-bold text-white shadow-xs animate-pulse">
                  {unreadCount}
                </span>
              )}
            </Link>

            <Link
              to="/"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--admin-surface)] hover:bg-[var(--admin-gold-light)] transition font-semibold"
              aria-label="View main website"
              title="View Main Website"
            >
              <ArrowLeft size={13} />
              <span className="hidden sm:inline">Site</span>
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--admin-gold-strong)] hover:bg-[var(--admin-gold-strong-hover)] text-white transition cursor-pointer font-semibold"
              aria-label="Sign out"
              title="Sign Out"
            >
              <LogOut size={13} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="lg:hidden border-b border-[var(--admin-border)] bg-white shadow-md">
          {sidebarContent}
        </div>
      )}

      {/* Independent Sidebar + Main Workspace */}
      <div className="mx-auto max-w-[1600px] flex flex-col lg:flex-row">
        <aside className="hidden lg:block w-64 shrink-0 border-r border-[var(--admin-border)] bg-white/80 min-h-[calc(100vh-64px)] sticky top-[64px] self-start">
          {sidebarContent}
        </aside>

        <main className="flex-1 min-w-0 px-2.5 sm:px-6 py-4 sm:py-6">
          <Outlet
            context={{
              setBadgeCounts,
              registerContactOpener,
            }}
          />
        </main>
      </div>
    </div>
  )
}
