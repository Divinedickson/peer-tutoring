import { authClient } from './authClient.js'
import { normalizeSchools } from '../utils/studentAccount.js'

export class StudentApiError extends Error {
  constructor(code, message, fields = {}, retryAfter = 0) { super(message); this.code = code; this.fields = fields; this.retryAfter = retryAfter }
}

export function createStudentApi({ fetchImpl = (...args) => fetch(...args), getAccessToken = () => authClient.getAccessToken(), timeoutMs = 12000 } = {}) {
  async function request(path, { body, signal, authenticated = false, idempotencyKey } = {}) {
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal?.aborted) throw new StudentApiError('aborted', 'Request cancelled.')
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, timeoutMs)
    try {
      const access = authenticated ? await getAccessToken() : ''
      if (signal?.aborted) throw new StudentApiError('aborted', 'Request cancelled.')
      const response = await fetchImpl(path, { method: body === undefined ? 'GET' : 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
        referrerPolicy: 'same-origin',
        headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(access ? { Authorization: `Bearer ${access}` } : {}), ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      let data
      try { data = await response.json() } catch { throw new StudentApiError('unavailable', 'This account service is not available right now. Please try again later.') }
      if (!response.ok) {
        if (response.status === 503 && path === '/api/accounts/student-register/' && data?.code === 'signup_pending') throw new StudentApiError('pending', 'Your signup was saved, but its result is not ready. Wait briefly and retry this form without changing your details, or request a new verification link.')
        if (response.status === 404 && authenticated) throw new StudentApiError('missing', 'No student school is saved on this account yet.')
        if (response.status === 429) throw new StudentApiError('limited', 'Please wait before trying again.', {}, Math.min(3600, Math.max(1, Number(response.headers.get('Retry-After')) || 60)))
        if (response.status === 401) throw new StudentApiError('signin', 'Please sign in again to check your student account.')
        if (response.status === 400 && path.includes('/password-reset/')) {
          throw new StudentApiError('validation', data.password?.[0] || data.email?.[0] || data.detail || 'This reset link is invalid or incomplete. Request a new link.')
        }
        if (response.status === 400) {
          const allowed = ['first_name', 'last_name', 'email', 'password', 'password_confirm', 'university', 'current_student_confirmed', 'age_18_or_older_confirmed', 'student_year', 'name', 'country']
          const fields = Object.fromEntries(allowed.flatMap((key) => { const message = Array.isArray(data?.[key]) ? data[key][0] : data?.[key]; return typeof message === 'string' ? [[key, message.slice(0, 250)]] : [] }))
          if (path === '/api/accounts/student-register/' && Array.isArray(data?.non_field_errors) && typeof data.non_field_errors[0] === 'string') throw new StudentApiError('validation', data.non_field_errors[0].slice(0, 250), fields)
          throw new StudentApiError(path.includes('verify-student-email') ? 'verification' : 'validation', path.includes('verify-student-email') ? 'This verification link is invalid, expired, or already used. Request a new link, or sign in if you already verified.' : path.includes('school-requests') ? 'Check your school request details.' : 'Check your details. If you already have an account, sign in or request a new verification link.', fields)
        }
        throw new StudentApiError('unavailable', 'This account service is not available right now. Please try again later.')
      }
      return data
    } catch (error) {
      if (signal?.aborted) throw new StudentApiError('aborted', 'Request cancelled.')
      if (error instanceof StudentApiError) throw error
      throw new StudentApiError('unavailable', 'We couldn’t confirm that the request completed. Check your connection before trying again.')
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
  }
  return {
    requestPasswordReset: (email, signal) => request('/api/accounts/password-reset/', { body: { email }, signal }),
    confirmPasswordReset: (payload, signal) => request('/api/accounts/password-reset/confirm/', { body: payload, signal }),
    schools: async (signal) => {
      const data = await request('/api/universities/', { signal })
      if (signal?.aborted) throw new StudentApiError('aborted', 'Request cancelled.')
      try { return normalizeSchools(data) }
      catch { throw new StudentApiError('contract', 'The approved school directory could not be read. Please try again.') }
    },
    requestSchool: async (payload, options) => {
      const data = await request('/api/universities/school-requests/', { ...options, body: payload })
      if (data?.received !== true) throw new StudentApiError('contract', 'We couldn’t confirm your school request. Please try again later.')
      return data
    },
    register: async (payload, options) => {
      const data = await request('/api/accounts/student-register/', { ...options, body: payload })
      if (!Number.isInteger(data?.id) || data.id <= 0 || data.email?.toLowerCase() !== payload.email || data.student_membership?.university !== payload.university || typeof data.verification_email_sent !== 'boolean') throw new StudentApiError('contract', 'We couldn’t confirm student account setup. Try signing in or requesting a verification link before submitting again.')
      return data
    },
    verify: async (token, signal) => {
      const data = await request('/api/accounts/verify-student-email/', { body: { token }, signal })
      if (data?.email_verified !== true || data?.membership_email_verified !== true) throw new StudentApiError('contract', 'Your school verification could not be confirmed. Please try again later.')
      return data
    },
    resend: (email, signal) => request('/api/accounts/student-resend-verification/', { body: { email: email.trim().toLowerCase() }, signal }),
    membership: (signal) => request('/api/universities/membership/', { authenticated: true, signal }),
  }
}

export const studentApi = createStudentApi()
