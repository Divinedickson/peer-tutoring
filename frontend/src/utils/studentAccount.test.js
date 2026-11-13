import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSchools, schoolEmailMatches, studentRegistrationPayload, validateSchoolRequest, validateStudentAccount, verifiedStudentMembership } from './studentAccount.js'

const schools = normalizeSchools([{ id: 12, name: 'Example University', email_domains: ['students.example.edu'] }])
const values = { first_name: ' Ada ', last_name: ' Student ', university: '12', email: ' ADA@students.example.edu ', password: '  correct horse  ', password_confirm: '  correct horse  ', current_student_confirmed: true, age_18_or_older_confirmed: true, student_year: 'junior' }

test('school directory uses active real IDs and exact approved domains, not sample names', () => {
  assert.deepEqual(normalizeSchools({ results: [{ id: 2, name: ' Second ', email_domains: ['MAIL.EXAMPLE.EDU'] }, { id: 1, name: 'Inactive', is_active: false }, { id: 'wpu', name: 'Sample' }, { id: 2, name: 'Duplicate' }] }), [{ id: '2', name: 'Second', domains: ['mail.example.edu'] }])
  assert.throws(() => normalizeSchools('<html>unavailable</html>'))
})
test('live school directory retains country, state and aliases without treating them as verification', () => {
  assert.deepEqual(normalizeSchools([{ id: 13, name: 'Example University', country: 'United States', state: 'New Jersey', aliases: ['EU'], email_domains: [] }]), [
    { id: '13', name: 'Example University', country: 'United States', state: 'New Jersey', aliases: ['EU'], domains: [] },
  ])
})
test('missing-school requests require school, country and contact email independently of signup', () => {
  assert.deepEqual(validateSchoolRequest({ unlisted_name: 'Example College', country: 'Canada', email: 'student@example.com' }), {})
  assert.deepEqual(Object.keys(validateSchoolRequest({ unlisted_name: '', country: '', email: 'bad' })).sort(), ['country', 'email', 'unlisted_name'])
})
test('similar domains, arbitrary edu addresses and unapproved subdomains never prove a school', () => {
  assert.equal(schoolEmailMatches(values.email, schools[0]), true)
  for (const email of ['a@evil.edu', 'a@students.example.edu.evil.com', 'a@sub.students.example.edu', 'a@@students.example.edu', 'a b@students.example.edu']) assert.equal(schoolEmailMatches(email, schools[0]), false)
})
test('account eligibility requires affirmative enrollment and 18+ confirmations', () => {
  assert.deepEqual(validateStudentAccount(values, schools), {})
  const errors = validateStudentAccount({ ...values, current_student_confirmed: false, age_18_or_older_confirmed: 'true', email: 'a@wrong.edu' }, schools)
  assert.deepEqual(Object.keys(errors).sort(), ['age_18_or_older_confirmed', 'current_student_confirmed', 'email'])
  assert.ok(validateStudentAccount({ ...values, university: 'other' }, schools).university)
})
test('registration sends whitelisted student fields and preserves password characters', () => {
  const payload = studentRegistrationPayload({ ...values, email_verified: true, role: 'admin', student_year: 'alumni' })
  assert.equal(payload.email, 'ada@students.example.edu')
  assert.equal(payload.university, 12)
  assert.equal(payload.password, values.password)
  for (const key of ['email_verified', 'role', 'student_year']) assert.equal(key in payload, false)
})
test('school affiliation stays pending without all server flags and an approved matching mailbox', () => {
  const membership = { university: 12, university_email: 'ada@students.example.edu', email_verified: true, current_student_confirmed: true, age_18_or_older_confirmed: true, student_year: 'junior' }
  assert.equal(verifiedStudentMembership(membership, schools).verified, true)
  for (const key of ['email_verified', 'current_student_confirmed', 'age_18_or_older_confirmed']) assert.equal(verifiedStudentMembership({ ...membership, [key]: false }, schools).verified, false)
  assert.equal(verifiedStudentMembership({ ...membership, university_email: 'ada@wrong.edu' }, schools).verified, false)
  assert.equal(verifiedStudentMembership(membership, []).verified, false)
  assert.equal(verifiedStudentMembership({ ...membership, university: 42, university_name: 'Example University' }, schools).verified, false)
})
