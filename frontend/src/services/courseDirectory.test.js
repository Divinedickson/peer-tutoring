import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'
import { createCourseDirectory, filterCourses } from './courseDirectory.js'

const courses = [
  { id: 31, code: 'TEST101', title: 'Test fundamentals', university: 12, university_name: 'Example University' },
  { id: 44, code: 'BIO200', title: 'Biology', university: 18, university_name: 'Another University' },
]
const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
const response = (data, status = 200) => new Response(JSON.stringify(data), { status })

test('catalog loads authenticated real courses without querying tutors or sessions', async () => {
  const paths = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    paths.push(path)
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.equal(options.method, 'GET')
    return response(courses.map((course) => ({ ...course, private_field: 'ignored' })))
  } })
  assert.deepEqual(await api.courses(7), courses)
  assert.deepEqual(paths, ['/api/tutoring/courses/'])
})

test('course search trims and matches case-insensitive partial real names/codes; university uses real ID', () => {
  for (const query of [' test101 ', 'Fundament', 'test']) assert.deepEqual(filterCourses(courses, query), [courses[0]])
  assert.deepEqual(filterCourses(courses, '', '18'), [courses[1]])
  assert.deepEqual(filterCourses(courses, 'test', '18'), [])
  assert.deepEqual(filterCourses(courses, 'unmatched'), [])
  assert.deepEqual(filterCourses(courses, '   '), courses)
})

test('empty catalog, auth/permission/server errors, and malformed responses are distinct', async () => {
  assert.deepEqual(await createTutoringApi({ auth, fetchImpl: async () => response([]) }).courses(7), [])
  for (const [status, data, code] of [[401, {}, 'signin'], [403, { detail: 'Not allowed.' }, 'permission'],
    [500, {}, 'unavailable'], [200, [{ ...courses[0], id: 'preview' }], 'contract']]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response(data, status) }).courses(7), { code })
  }
})

test('directory loading/ready/error and refresh never use a preview fallback', async () => {
  let fail = false
  const directory = createCourseDirectory(7, { courses: async () => {
    if (fail) throw new Error('Offline')
    return courses
  } })
  const pending = directory.start()
  assert.equal(directory.getSnapshot().phase, 'loading')
  await pending
  assert.deepEqual(directory.getSnapshot().courses, courses)
  fail = true
  await directory.refresh()
  assert.equal(directory.getSnapshot().phase, 'error')
  assert.deepEqual(directory.getSnapshot().courses, [])
  directory.stop()
})

test('stop clears previous account and ignores late responses; refresh ignores earlier reads', async () => {
  const reads = []
  const directory = createCourseDirectory(7, { courses: () => new Promise((resolve) => reads.push(resolve)) })
  const first = directory.start(), second = directory.refresh()
  reads[1]([courses[1]])
  await second
  reads[0]([courses[0]])
  await first
  assert.deepEqual(directory.getSnapshot().courses, [courses[1]])
  const last = directory.refresh()
  directory.stop()
  reads[2](courses)
  await last
  assert.deepEqual(directory.getSnapshot().courses, [])
})

test('API discards course results if the authenticated account changes during the read', async () => {
  let userId = 7
  const api = createTutoringApi({ auth: { ...auth, getSnapshot: () => ({ user: { id: userId } }) },
    fetchImpl: async () => { userId = 8; return response(courses) } })
  await assert.rejects(api.courses(7), { code: 'signin' })
})

 test('shared course metadata is accepted with null university fields', async () => {
  const course = { id: 55, code: 'PHYS101', title: 'Physics I', university: null, university_name: null }
  const api = createTutoringApi({ auth, fetchImpl: async () => response([course]) })
  assert.deepEqual(await api.courses(7), [course])
})
