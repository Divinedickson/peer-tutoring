import test from 'node:test'
import assert from 'node:assert/strict'
import { navigationHref, parseNavigation, safeSignInReturn } from './navigation.js'

test('student account screens support direct links and a safe return destination', () => {
  for (const path of ['/create-account', '/verify-student-email', '/student-status']) assert.equal(navigationHref(parseNavigation(path)), path)
  const state = parseNavigation('/create-account?next=%2Fsessions%3Fview%3Dpending')
  assert.equal(state.signInReturnTo, '/sessions?view=pending')
  assert.equal(navigationHref(state), '/create-account?next=%2Fsessions%3Fview%3Dpending')
})
test('tokens, passwords, external destinations and recursive auth links cannot enter canonical history', () => {
  assert.equal(navigationHref(parseNavigation('/verify-student-email?token=secret&password=secret')), '/verify-student-email')
  for (const value of ['https://evil.example', '//evil.example', '/sign-in', '/create-account', '/verify-student-email']) assert.equal(safeSignInReturn(value), '/tutors')
  assert.equal(safeSignInReturn('/student-status'), '/student-status')
})
