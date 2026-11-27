import test from 'node:test'
import assert from 'node:assert/strict'
import { createStudentApi } from './studentApi.js'
import { showWorkspace } from './workspaceAccess.js'
import { parseNavigation } from '../utils/navigation.js'

test('password recovery uses public API requests and preserves validation guidance', async () => {
  const calls = []
  const api = createStudentApi({ fetchImpl: async (url, options) => { calls.push({ url, options }); return { ok: true, json: async () => ({ detail: 'Confirmation' }) } } })
  await api.requestPasswordReset('fixture@example.com')
  await api.confirmPasswordReset({ uid: 'fixture', token: 'fixture', password: 'fixture' })
  assert.equal(calls[0].url, '/api/accounts/password-reset/')
  assert.equal(calls[1].url, '/api/accounts/password-reset/confirm/')
  assert.equal(calls[1].options.headers.Authorization, undefined)
  const invalid = createStudentApi({ fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ password: ['Choose a longer password.'] }) }) })
  await assert.rejects(invalid.confirmPasswordReset({}), /Choose a longer password/)
})
test('workspace remains hidden on public recovery pages and while restoring sign-in', () => {
  for (const path of ['/forgot-password', '/reset-password']) {
    const page = parseNavigation(path).activePage
    assert.notEqual(page, 'not-found')
    assert.equal(showWorkspace({ phase: 'authenticated', user: { id: 1 } }, page), false)
  }
  assert.equal(showWorkspace({ phase: 'checking', user: { id: 1 } }, 'browse'), false)
})
