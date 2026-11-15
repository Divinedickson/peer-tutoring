import test from 'node:test'
import assert from 'node:assert/strict'
import { createStudentApi } from './studentApi.js'
import { searchSchoolSuggestions } from '../utils/schoolSuggestions.js'
import { schoolEmailMatches, studentRegistrationPayload, validateStudentAccount } from '../utils/studentAccount.js'

const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const directory = [
  { id: 71, name: 'William Paterson University', is_active: true, email_domains: ['student.wpunj.edu'] },
  { id: 92, name: 'Example University', is_active: true, email_domains: ['students.example.edu'] },
]

test('approved directory GET is public and uses the existing same-origin client', async () => {
  const api = createStudentApi({ getAccessToken: () => { assert.fail('Public directory must not request auth') }, fetchImpl: async (url, options) => {
    assert.equal(url, '/api/universities/')
    assert.equal(options.method, 'GET')
    assert.equal(options.mode, 'same-origin')
    assert.equal(options.headers.Authorization, undefined)
    assert.equal(options.body, undefined)
    return response(directory)
  } })
  const schools = await api.schools()
  assert.deepEqual(schools.map((school) => school.id), ['92', '71'])
  assert.deepEqual(schools[1].domains, ['student.wpunj.edu'])
  assert.equal(schools[1].country, undefined)
})

test('picker search and selection preserve the Django ID, not an array index or preview ID', async () => {
  const schools = await createStudentApi({ fetchImpl: async () => response(directory) }).schools()
  for (const query of ['William Paterson', 'WPU']) {
    const [selected] = searchSchoolSuggestions(schools, query).items
    assert.equal(selected.id, String(directory[0].id))
    assert.equal(selected.name, directory[0].name)
    assert.equal(schoolEmailMatches('student@student.wpunj.edu', selected), true)
    assert.equal(schoolEmailMatches('student@sub.student.wpunj.edu', selected), false)
    // Exercise the existing conversion only; do not send account creation.
    const payload = studentRegistrationPayload({ first_name: '', last_name: '', email: '', university: selected.id })
    assert.equal(payload.university, 71)
  }
})

test('preview and inactive entries cannot become approved picker options or pass selection validation', async () => {
  const api = createStudentApi({ fetchImpl: async () => response([
    ...directory, { id: 'preview-1', name: 'Preview University', email_domains: ['preview.edu'] },
    { id: 99, name: 'Inactive University', is_active: false, email_domains: ['inactive.edu'] },
    { id: Number.MAX_SAFE_INTEGER + 1, name: 'Unsafe ID' },
  ]) })
  const schools = await api.schools()
  assert.equal(schools.length, 2)
  assert.deepEqual(searchSchoolSuggestions(schools, 'Preview').items, [])
  const invalid = validateStudentAccount({ first_name: '', last_name: '', email: '', university: 'preview-1', password: '', password_confirm: '' }, schools)
  assert.ok(invalid.university)
})

test('empty live directory stays empty and schools without domains grant no email approval', async () => {
  assert.deepEqual(await createStudentApi({ fetchImpl: async () => response([]) }).schools(), [])
  const [school] = await createStudentApi({ fetchImpl: async () => response([{ id: 71, name: 'No approved domains', email_domains: [] }]) }).schools()
  assert.equal(schoolEmailMatches('student@anything.edu', school), false)
})

test('directory failures remain errors; retry loads live rows without a preview fallback', async () => {
  let calls = 0
  const api = createStudentApi({ fetchImpl: async () => ++calls === 1 ? response({}, 503) : response(directory) })
  await assert.rejects(api.schools(), { code: 'unavailable' })
  assert.equal((await api.schools()).length, 2)
  await assert.rejects(createStudentApi({ fetchImpl: async () => new Response('<html>internal details</html>', { status: 500 }) }).schools(), { code: 'unavailable' })
})

test('malformed or partial directory responses cannot masquerade as the complete directory', async () => {
  for (const data of [{}, null, { results: directory, next: '/next' }, { results: directory, previous: '/previous' }, { results: directory, count: 100 }]) {
    await assert.rejects(createStudentApi({ fetchImpl: async () => response(data) }).schools(), { code: 'contract' })
  }
})

test('aborted directory requests cannot repopulate a page after navigation', async () => {
  const controller = new AbortController()
  const api = createStudentApi({ fetchImpl: async () => { controller.abort(); return response(directory) } })
  await assert.rejects(api.schools(controller.signal), { code: 'aborted' })
})
