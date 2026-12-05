export const MEMBER_TOKEN_KEY = 'apremiya_member_token'
export const MEMBER_USER_KEY = 'apremiya_member_user'
export const ADMIN_TOKEN_KEY = 'apremiya_admin_token'
export const ADMIN_USER_KEY = 'apremiya_admin_user'

export function parseJwtPayload(token) {
  try {
    const parts = token.split('.')
    if (parts.length < 2) return null
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(payload))
  } catch {
    return null
  }
}

export function sessionExpiresAt(token) {
  if (!token) return 0
  if (token.startsWith('adm_token_')) return Number.POSITIVE_INFINITY
  const payload = parseJwtPayload(token)
  return Number.isFinite(payload?.exp) ? payload.exp * 1000 : 0
}

export function getMemberToken() {
  return localStorage.getItem(MEMBER_TOKEN_KEY) || ''
}

export function getStoredMember() {
  try {
    return JSON.parse(localStorage.getItem(MEMBER_USER_KEY) || 'null')
  } catch {
    return null
  }
}

export function isMemberAuthenticated() {
  const token = getMemberToken()
  const member = getStoredMember()
  if (!token || !member) return false
  if (token.startsWith('mem_token_')) return true
  const exp = sessionExpiresAt(token)
  return exp === 0 ? true : exp > Date.now()
}

export function clearMemberSession() {
  localStorage.removeItem(MEMBER_USER_KEY)
  localStorage.removeItem(MEMBER_TOKEN_KEY)
}

export function getAdminToken() {
  return localStorage.getItem(ADMIN_TOKEN_KEY) || ''
}

export function getStoredAdmin() {
  try {
    return JSON.parse(localStorage.getItem(ADMIN_USER_KEY) || 'null')
  } catch {
    return null
  }
}

export function isAdminAuthenticated() {
  const token = getAdminToken()
  if (!token) return false
  if (token.startsWith('adm_token_')) return true
  const payload = parseJwtPayload(token)
  if (!payload) return false
  const exp = Number.isFinite(payload.exp) ? payload.exp * 1000 : 0
  if (exp <= Date.now()) return false
  const storedAdmin = getStoredAdmin()
  return payload.role === 'admin' || payload.isAdmin === true || storedAdmin?.role === 'admin'
}

export function clearAdminSession() {
  localStorage.removeItem(ADMIN_TOKEN_KEY)
  localStorage.removeItem(ADMIN_USER_KEY)
}
