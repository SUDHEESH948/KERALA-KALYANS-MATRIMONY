import { useState, useEffect } from 'react'
import { Routes, Route, useLocation, useNavigate, useParams } from 'react-router-dom'
import HomePage from './pages/HomePage'
import AdminPage from './pages/AdminPage'
import AdminLoginPage from './pages/AdminLoginPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import MemberMatchesPage from './pages/MemberMatchesPage'
import ProfileDetailsPage from './pages/ProfileDetailsPage'
import NotFoundPage from './pages/NotFoundPage'
import AdminLayout from './layouts/AdminLayout'
import {
  AdminIndexRedirect,
  AdminLoginGuard,
  AdminProtectedRoute,
  ChangePasswordProtectedRoute,
  MemberProtectedRoute,
  ProfileProtectedRoute,
} from './components/RouteGuards'
import { NotificationProvider } from './context/NotificationContext'
import NotificationCenterModal from './components/NotificationCenterModal'
import FloatingWhatsAppButton from './components/FloatingWhatsAppButton'
import MembershipWarning from './components/MembershipWarning'
import { defaultContact, requestContact } from './config/contact'
import { updatePageSeo } from './utils/seo'
import {
  clearMemberSession,
  getStoredMember,
  isAdminAuthenticated,
} from './utils/auth'

function ProfileDetailsRoute({ currentMember }) {
  const { id } = useParams()
  const navigate = useNavigate()

  return (
    <ProfileDetailsPage
      profileId={id}
      currentMember={currentMember}
      onBack={() => {
        if (window.history.length > 1) {
          navigate(-1)
        } else if (isAdminAuthenticated()) {
          navigate('/admin/dashboard')
        } else if (currentMember) {
          navigate('/matches')
        } else {
          navigate('/')
        }
      }}
    />
  )
}

export default function App() {
  const location = useLocation()
  const navigate = useNavigate()

  const [currentMember, setCurrentMember] = useState(() => getStoredMember())
  const [contact, setContact] = useState(defaultContact)

  const isAdminRoute = location.pathname.startsWith('/admin')
  const isChangePasswordRoute = location.pathname === '/change-password'
  const isMatchesRoute = location.pathname === '/matches'
  const isProfileRoute = location.pathname.startsWith('/profile/')

  // Sync member state from storage on route transitions & cross-tab storage events
  useEffect(() => {
    setCurrentMember(getStoredMember())
  }, [location.pathname])

  useEffect(() => {
    const syncMember = () => setCurrentMember(getStoredMember())
    window.addEventListener('storage', syncMember)
    return () => window.removeEventListener('storage', syncMember)
  }, [])

  useEffect(() => {
    if (isAdminRoute) return
    const request = new AbortController()
    requestContact({ signal: request.signal }).then(setContact).catch(() => {})
    return () => request.abort()
  }, [isAdminRoute])

  useEffect(() => {
    if (isProfileRoute) {
      updatePageSeo('profile')
    } else if (isChangePasswordRoute) {
      updatePageSeo('changePassword')
    } else if (isAdminRoute) {
      updatePageSeo('admin')
    } else if (isMatchesRoute) {
      updatePageSeo('matches')
    } else {
      updatePageSeo('home')
    }
  }, [isProfileRoute, isChangePasswordRoute, isAdminRoute, isMatchesRoute])

  const openAdmin = () => {
    navigate('/admin')
  }

  const openMatches = (member) => {
    if (member) setCurrentMember(member)
    navigate('/matches')
  }

  const navigateHome = () => {
    navigate('/')
  }

  const handleLogoutMember = () => {
    clearMemberSession()
    setCurrentMember(null)
    navigate('/')
  }

  const handlePasswordChangedSuccess = (member) => {
    if (member) setCurrentMember(member)
    navigate('/matches', { replace: true })
  }

  return (
    <NotificationProvider>
      <div className="relative overflow-x-clip">
        <Routes>
          {/* Public Routes */}
          <Route
            path="/"
            element={
              <HomePage
                contact={contact}
                onOpenAdmin={openAdmin}
                onOpenMatches={openMatches}
                currentMember={currentMember}
                onLogoutMember={handleLogoutMember}
              />
            }
          />
          <Route
            path="/login"
            element={
              <HomePage
                contact={contact}
                onOpenAdmin={openAdmin}
                onOpenMatches={openMatches}
                currentMember={currentMember}
                onLogoutMember={handleLogoutMember}
                initialLoginOpen={true}
              />
            }
          />

          {/* User (Member) Protected Routes */}
          <Route element={<ChangePasswordProtectedRoute />}>
            <Route
              path="/change-password"
              element={
                <ChangePasswordPage
                  onPasswordChanged={handlePasswordChangedSuccess}
                />
              }
            />
          </Route>

          <Route element={<MemberProtectedRoute />}>
            <Route
              path="/matches"
              element={
                <MemberMatchesPage
                  currentMember={currentMember}
                  onLogout={handleLogoutMember}
                  onNavigateHome={navigateHome}
                />
              }
            />
          </Route>

          <Route element={<ProfileProtectedRoute />}>
            <Route
              path="/profile/:id"
              element={<ProfileDetailsRoute currentMember={currentMember} />}
            />
          </Route>

          {/* Admin Routes */}
          <Route path="/admin" element={<AdminIndexRedirect />} />
          <Route
            path="/admin/login"
            element={
              <AdminLoginGuard>
                <AdminLoginPage />
              </AdminLoginGuard>
            }
          />
          <Route element={<AdminProtectedRoute />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route path="dashboard" element={<AdminPage activeTab="profiles" />} />
              <Route path="profiles" element={<AdminPage activeTab="profiles" />} />
              <Route path="whatsapp" element={<AdminPage activeTab="whatsapp" />} />
              <Route path="inquiries" element={<AdminPage activeTab="inquiries" />} />
              <Route path="notifications" element={<AdminPage activeTab="notifications" />} />
              <Route path="settings" element={<AdminPage activeTab="settings" />} />
              <Route path="happy-couples" element={<AdminPage activeTab="happy-couples" />} />
            </Route>
          </Route>

          {/* Dedicated 404 Page */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>

        {/* Global Common Notification Pop-up Stack & Center Drawer */}
        <NotificationCenterModal onNavigateAdmin={openAdmin} />
        {currentMember &&
          !currentMember.mustChangePassword &&
          !isAdminRoute &&
          !isChangePasswordRoute && (
            <MembershipWarning key={currentMember.id} memberId={currentMember.id} />
          )}
        {/* Floating WhatsApp Contact Button (Hidden on Admin Pages) */}
        {!isAdminRoute && (
          <FloatingWhatsAppButton
            number={contact.whatsapp}
            inline={Boolean(isMatchesRoute)}
          />
        )}
      </div>
    </NotificationProvider>
  )
}
