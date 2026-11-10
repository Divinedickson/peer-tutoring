import test from 'node:test'
import assert from 'node:assert/strict'
import { createStudentApi } from './studentApi.js'

const response = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })

test('student registration uses its explicit new contract and never falls back to legacy register', async () => {
  const calls = []
  const payload = { email: 'a@school.edu', university: 2, password: ' exact password ' }
  const api = createStudentApi({ fetchImpl: async (path, options) => { calls.push({ path, options }); return response({ id: 1, email: payload.email, student_membership: { university: 2 }, verification_email_sent: true }, 201) } })
  await api.register(payload, { idempotencyKey: 'same-attempt' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].path, '/api/accounts/student-register/')
  assert.equal(calls[0].options.headers['Idempotency-Key'], 'same-attempt')
  assert.equal(JSON.parse(calls[0].options.body).password, payload.password)
  assert.equal(calls[0].options.redirect, 'error')
})
test('missing-school requests use a separate pending-only contract with no account credentials', async () => {
  let call
  const api = createStudentApi({ fetchImpl: async (path, options) => { call = { path, options }; return response({ received: true }, 202) } })
  await api.requestSchool({ name: 'Example College', country: 'Canada', email: 'student@example.com' }, { idempotencyKey: 'request-1' })
  assert.equal(call.path, '/api/universities/school-requests/')
  assert.equal(call.options.headers['Idempotency-Key'], 'request-1')
  const body = JSON.parse(call.options.body)
  assert.deepEqual(Object.keys(body).sort(), ['country', 'email', 'name'])
  for (const data of [{ detail: 'Saved' }, { received: false }]) await assert.rejects(createStudentApi({ fetchImpl: async () => response(data) }).requestSchool(body), { code: 'contract' })
})
test('an ordinary account response cannot masquerade as a saved student membership', async () => {
  const api = createStudentApi({ fetchImpl: async () => response({ id: 1, email: 'a@school.edu', email_verified: false }, 201) })
  await assert.rejects(api.register({ email: 'a@school.edu', university: 2 }), { code: 'contract' })
})
test('verification requires both account and school flags, not just HTTP success', async () => {
  for (const body of [{ detail: 'Email verified' }, { email_verified: true }, { email_verified: true, membership_email_verified: false }]) {
    await assert.rejects(createStudentApi({ fetchImpl: async () => response(body) }).verify('token'), { code: 'contract' })
  }
  let options
  const api = createStudentApi({ fetchImpl: async (_, request) => { options = request; return response({ email_verified: true, membership_email_verified: true }) } })
  await api.verify('private-token')
  assert.equal(JSON.parse(options.body).token, 'private-token')
})
test('expired tokens and throttling receive distinct safe errors', async () => {
  await assert.rejects(createStudentApi({ fetchImpl: async () => response({ token: ['secret server details'] }, 400) }).verify('expired'), (error) => error.code === 'verification' && !error.message.includes('secret'))
  await assert.rejects(createStudentApi({ fetchImpl: async () => response({}, 429, { 'Retry-After': '120' }) }).resend('a@school.edu'), (error) => error.code === 'limited' && error.retryAfter === 120)
})
test('membership reads use the current access token and distinguish missing affiliation', async () => {
  let header
  const api = createStudentApi({ getAccessToken: async () => 'memory-only-access', fetchImpl: async (_, options) => { header = options.headers.Authorization; return response({ detail: 'Missing' }, 404) } })
  await assert.rejects(api.membership(), { code: 'missing' })
  assert.equal(header, 'Bearer memory-only-access')
})
test('HTML failures and aborted calls cannot become verification success', async () => {
  const api = createStudentApi({ fetchImpl: async () => new Response('<html>internal exception</html>', { status: 503 }) })
  await assert.rejects(api.verify('token'), (error) => error.code === 'unavailable' && !error.message.includes('internal'))
  const controller = new AbortController(); controller.abort()
  await assert.rejects(api.verify('token', controller.signal), { code: 'aborted' })
})
