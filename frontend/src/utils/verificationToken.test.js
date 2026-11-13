import test from 'node:test'
import assert from 'node:assert/strict'
import { captureStudentVerification, clearStudentVerificationToken, getStudentVerificationToken } from './verificationToken.js'

test('email verification token is removed before navigation history is captured', () => {
  let written
  const state = { unrelated: true }
  captureStudentVerification({ href: 'https://app.example/verify-student-email?token=private&next=%2Fsessions' }, { state, replaceState: (...args) => { written = args } })
  assert.equal(getStudentVerificationToken(), 'private')
  assert.deepEqual(written, [state, '', '/verify-student-email?next=%2Fsessions'])
  clearStudentVerificationToken()
  assert.equal(getStudentVerificationToken(), '')
})
test('oversized tokens are discarded and unrelated pages cannot supply a token', () => {
  captureStudentVerification({ href: 'https://app.example/verify-student-email?token=' + 'x'.repeat(4097) }, { state: null, replaceState() {} })
  assert.equal(getStudentVerificationToken(), '')
  captureStudentVerification({ href: 'https://app.example/tutors?token=untrusted' }, { state: null, replaceState() { throw Error('Must not replace') } })
  assert.equal(getStudentVerificationToken(), '')
})
