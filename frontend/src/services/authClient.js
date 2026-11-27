export const authEventName = 'studycircle:account-change'

export class AuthError extends Error {
  constructor(code, message, fields = {}) {
    super(message)
    this.name = 'AuthError'
    this.code = code
    this.fields = fields
  }
}

export function accountName(user) {
  return [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim() || user?.email || 'Your account'
}

export function accountInitials(user) {
  const names = [user?.first_name, user?.last_name].filter((name) => typeof name === 'string' && name.trim())
  return names.length ? names.map((name) => [...name.trim()][0]).join('').toLocaleUpperCase()
    : [...(user?.email || '?')].slice(0, 2).join('').toLocaleUpperCase()
}

function publicUser(value) {
  if (!value || !Number.isInteger(value.id) || value.id <= 0 || typeof value.email !== 'string' || value.email_verified !== true) {
    throw new AuthError('unavailable', 'We couldn’t complete sign-in. Please try again.')
  }
  return Object.freeze({ id: value.id, email: value.email, first_name: typeof value.first_name === 'string' ? value.first_name : '', last_name: typeof value.last_name === 'string' ? value.last_name : '', email_verified: true })
}

function expiry(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(globalThis.atob(part))
    return Number.isFinite(payload.exp) ? payload.exp * 1000 : 0
  } catch { return 0 }
}

function browserCookieLock(task) {
  return globalThis.navigator?.locks?.request
    ? globalThis.navigator.locks.request('studycircle-account-cookie', { mode: 'exclusive' }, task)
    : task()
}

function broadcast(type) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(authEventName, { detail: { type } }))
}

export function createAuthClient({ fetchImpl = (...args) => globalThis.fetch(...args), now = Date.now, timeoutMs = 10000, cookieLock = browserCookieLock, onAccountChange = broadcast } = {}) {
  const listeners = new Set()
  let snapshot = Object.freeze({ phase: 'checking', user: null, restoreError: '', signingOut: false, logoutError: '' })
  // Credentials and access tokens stay in memory. Django owns the HttpOnly
  // refresh cookie; no credentials or account records enter browser storage.
  let access = ''
  let expiresAt = 0
  let revision = 0
  let queue = Promise.resolve()
  let restoration = null
  let initialization = null
  let logout = null
  let deletion = null

  function update(patch) {
    snapshot = Object.freeze({ ...snapshot, ...patch })
    listeners.forEach((listener) => listener())
  }

  function clear(patch = {}) {
    access = ''
    expiresAt = 0
    update({ phase: 'anonymous', user: null, restoreError: '', signingOut: false, logoutError: '', ...patch })
  }

  function exclusive(task) {
    const result = queue.then(() => cookieLock(task))
    queue = result.catch(() => {})
    return result
  }

  async function request(path, { method = 'GET', body, headers = {}, signal } = {}) {
    if (signal?.aborted) throw new AuthError('aborted', 'Sign-in was cancelled.')
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, timeoutMs)
    try {
      const response = await fetchImpl(`/api/accounts/${path}/`, {
        // Override the page's no-referrer policy only for same-origin API calls.
        // Firefox can otherwise send Origin: null on POST, failing Django CSRF.
        referrerPolicy: 'same-origin',
        method, credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      if (response.status === 204) return { status: 204, data: null }
      let data
      try { data = await response.json() } catch { throw new AuthError('unavailable', 'We couldn’t reach sign-in. Please try again.') }
      if (!response.ok) {
        if (path === 'delete') {
          if (response.status === 400) throw new AuthError('validation', 'Check your current password and confirm permanent deletion.')
          if (response.status === 429) throw new AuthError('throttled', 'Too many attempts. Wait an hour before trying again.')
          if (response.status === 409) throw new AuthError('changed', 'Your account changed. Review the confirmation and try again.')
          if (response.status !== 401) throw new AuthError('unavailable', 'We could not confirm account deletion. Try again; if your account is already gone, sign-in will no longer work.')
        }
        if (response.status === 401) throw new AuthError(path === 'login' ? 'credentials' : 'expired', path === 'login' ? 'The email or password is incorrect. Please try again.' : 'Please sign in again.')
        if (response.status === 403 && typeof data?.detail === 'string' && /csrf/i.test(data.detail)) throw new AuthError('csrf', 'We couldn’t complete sign-in. Please try again.')
        if (response.status === 400 && path === 'login') {
          const fields = Object.fromEntries(['email', 'password'].flatMap((key) => {
            const message = Array.isArray(data?.[key]) ? data[key][0] : data?.[key]
            return typeof message === 'string' ? [[key, message.slice(0, 250)]] : []
          }))
          throw new AuthError('validation', 'Check your sign-in details.', fields)
        }
        throw new AuthError('unavailable', 'Sign-in is temporarily unavailable. Please try again.')
      }
      return { status: response.status, data }
    } catch (error) {
      if (signal?.aborted) throw new AuthError('aborted', 'Sign-in was cancelled.')
      if (error instanceof AuthError) throw error
      throw new AuthError('unavailable', 'We couldn’t connect. Check your connection and try again.')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }

  async function cookieAction(path, body, signal) {
    // Login rotates Django's CSRF cookie. Obtain a fresh masked token for every
    // cookie action, including refresh/logout, instead of caching the old one.
    for (let attempt = 0; attempt < 2; attempt++) {
      const csrf = (await request('csrf', { signal })).data?.csrfToken
      if (typeof csrf !== 'string' || !csrf) throw new AuthError('unavailable', 'We couldn’t connect to sign-in. Please try again.')
      try { return await request(path, { method: 'POST', body, headers: { 'X-CSRFToken': csrf }, signal }) }
      catch (error) { if (error.code !== 'csrf' || attempt === 1) throw error }
    }
  }

  function accept(token, user) {
    if (typeof token !== 'string' || !token || expiry(token) <= now()) throw new AuthError('unavailable', 'We couldn’t complete sign-in. Please try again.')
    const account = publicUser(user)
    access = token
    expiresAt = expiry(token)
    update({ phase: 'authenticated', user: account, restoreError: '', signingOut: false, logoutError: '' })
    return account
  }

  function restore() {
    if (restoration) return restoration
    const version = revision
    restoration = exclusive(async () => {
      const token = (await cookieAction('refresh', {})).data?.access
      if (typeof token !== 'string' || !token) throw new AuthError('unavailable', 'We couldn’t check your saved sign-in. Please try again.')
      const user = (await request('me', { headers: { Authorization: `Bearer ${token}` } })).data
      if (version !== revision) return null
      return accept(token, user)
    }).catch((error) => {
      if (version === revision) clear(error.code === 'expired' ? {} : { phase: 'unavailable', restoreError: 'We couldn’t check your saved sign-in. You can retry or sign in below.' })
      return null
    }).finally(() => { restoration = null })
    return restoration
  }

  async function signIn(email, password, { signal } = {}) {
    const version = ++revision
    update({ restoreError: '', logoutError: '' })
    try {
      const { data } = await exclusive(() => cookieAction('login', { email: email.trim(), password }, signal))
      if (version !== revision || signal?.aborted) throw new AuthError('aborted', 'Sign-in was cancelled.')
      const user = accept(data?.access, data?.user)
      onAccountChange('signed-in')
      return user
    } catch (error) {
      if (version === revision) clear()
      throw error
    }
  }

  function signOut() {
    if (logout) return logout
    const version = ++revision
    update({ signingOut: true, logoutError: '' })
    logout = exclusive(() => cookieAction('logout', {})).then(() => {
      if (version === revision) { clear(); onAccountChange('signed-out') }
      return true
    }).catch(() => {
      // Keep the account visible when the server did not confirm logout. The
      // interface must not claim that a live refresh cookie has been revoked.
      if (version === revision) update({ signingOut: false, logoutError: 'We couldn’t finish signing out. Please try again.' })
      return false
    }).finally(() => { logout = null })
    return logout
  }

  function deleteAccount(userId, password, confirm) {
    if (deletion) return deletion
    const version = revision
    if (!snapshot.user || snapshot.user.id !== userId || confirm !== true || !password) {
      return Promise.reject(new AuthError('validation', 'Enter your current password and confirm deletion.'))
    }
    deletion = (async () => {
      if (!access || expiresAt <= now() + 30000) await restore()
      return exclusive(async () => {
        if (revision !== version || snapshot.user?.id !== userId) throw new AuthError('expired', 'Your account changed. Please sign in again.')
        const result = await request('delete', { method: 'POST', body: { password, confirm }, headers: { Authorization: `Bearer ${access}` } })
        if (result.status !== 204) throw new AuthError('unavailable', 'We could not confirm account deletion. Please try again.')
        if (revision !== version || snapshot.user?.id !== userId) return false
        revision++
        clear()
        onAccountChange('signed-out')
        return true
      })
    })().catch((error) => {
      if (error.code === 'expired' && revision === version) { revision++; clear(); onAccountChange('signed-out') }
      throw error
    }).finally(() => { deletion = null })
    return deletion
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    initialize: () => initialization ||= restore(),
    restore, signIn, signOut, deleteAccount,
    refreshIfNeeded: () => snapshot.user && expiresAt <= now() + 30000 ? restore() : Promise.resolve(snapshot.user),
    getAccessToken: async () => {
      if (!access || expiresAt <= now() + 30000) await restore()
      if (!access) throw new AuthError('expired', 'Please sign in again.')
      return access
    },
    receiveAccountChange: (type) => {
      revision++
      clear()
      if (type === 'signed-in') return restore()
      return Promise.resolve(null)
    },
  }
}

export const authClient = createAuthClient()
