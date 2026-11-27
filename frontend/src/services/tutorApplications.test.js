import { subscribeTutorApplicationsChanged } from './workspaceEvents.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'
import { applicationPayload, createTutorApplications } from './tutorApplications.js'
import { parseNavigation, safeSignInReturn } from '../utils/navigation.js'

const course = { id: 17, university: 9, university_name: 'Example University', code: 'TEST101', title: 'Test course' }
const application = { id: 22, course: 17, grade: 'A-', supporting_explanation: 'I can explain the course material.',
  status: 'pending', submitted_at: '2026-11-14T15:00:00Z', reviewed_at: null, review_note: '' }
const form = { courses: [course], applications: [], university: 9 }
const draft = { course: '17', grade: 'A-', supporting_explanation: '  I can explain the course material.  ' }
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
function fill(store) { Object.entries(draft).forEach(([key, value]) => store.change(key, value)) }

test('form uses current membership, eligibility-protected applications, and a numeric university course filter', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'GET')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    if (path === '/api/universities/membership/') return json({ university: 9, email_verified: true })
    if (path === '/api/tutoring/applications/') return json([application])
    assert.equal(path, '/api/tutoring/courses/?university=9')
    return json([course, { ...course, id: 18, university: 10 }])
  } })
  assert.deepEqual(await api.applicationForm(7), { ...form, applications: [application] })
  assert.deepEqual(calls, ['/api/universities/membership/', '/api/tutoring/applications/', '/api/tutoring/courses/?university=9'])
})

test('application POST whitelists the exact three fields and retains server pending status', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    assert.equal(path, '/api/tutoring/applications/')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.deepEqual(JSON.parse(options.body), { course: 17, grade: 'A-', supporting_explanation: application.supporting_explanation })
    return json({ ...application, user: 99, reviewed_by: 8 }, 201)
  } })
  assert.deepEqual(await api.applyToCourse(7, { ...draft, course: 17, user: 99, status: 'approved', file: 'ignored' }), application)
})

test('history reads all three review statuses and creates no preview results', async () => {
  const data = ['pending', 'approved', 'rejected'].map((status, i) => ({ ...application, id: i + 1, status }))
  const api = createTutoringApi({ auth, fetchImpl: async (path) => path.includes('membership') ? json({ university: 9 }) : path.includes('applications') ? json(data) : json([]) })
  const result = await api.applicationForm(7)
  assert.deepEqual(result.courses, [])
  assert.deepEqual(result.applications.map((item) => item.status), ['pending', 'approved', 'rejected'])
})

test('missing membership, expired sign-in, and current ineligibility block the form', async () => {
  for (const [status, code] of [[401, 'signin'], [403, 'permission'], [404, 'notfound']]) {
    const api = createTutoringApi({ auth, fetchImpl: async () => json({ detail: 'Current eligibility is required.' }, status) })
    await assert.rejects(api.applicationForm(7), { code })
  }
})

test('invalid grade, blank explanation and preview course IDs never submit', async () => {
  let calls = 0
  const api = createTutoringApi({ auth, fetchImpl: async () => { calls++; return json(application) } })
  for (const payload of [{ ...draft, course: 'preview' }, { ...draft, course: 17, grade: 'B' }, { ...draft, course: 17, supporting_explanation: ' \n ' }]) {
    await assert.rejects(api.applyToCourse(7, payload), { code: 'validation' })
  }
  assert.equal(calls, 0)
})

test('client validation requires a listed course and rejects existing applications in any status', () => {
  assert.deepEqual(applicationPayload(draft, [course], []), { course: 17, grade: 'A-', supporting_explanation: application.supporting_explanation })
  assert.throws(() => applicationPayload({ ...draft, course: '18' }, [course], []), { code: 'validation' })
  for (const status of ['pending', 'approved', 'rejected']) assert.throws(() => applicationPayload(draft, [course], [{ ...application, status }]), { code: 'validation' })
})

test('Django duplicate and field validation messages are shown without local success', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async () => json({ non_field_errors: ['An application for this course already exists.'], grade: ['Invalid grade'], supporting_explanation: ['Required'] }, 400) })
  await assert.rejects(api.applyToCourse(7, { ...draft, course: 17 }), (error) => {
    assert.match(error.message, /already exists/)
    assert.deepEqual(error.fields, { grade: 'Invalid grade', supporting_explanation: 'Required' })
    return true
  })
})

test('uncertain or malformed POST responses never trigger automatic replay or claim approval', async () => {
  for (const response of ['network', 'html', 'wrong-course', 'approved']) {
    let calls = 0
    const api = createTutoringApi({ auth, fetchImpl: async () => {
      calls++
      if (response === 'network') throw new TypeError('Offline')
      if (response === 'html') return new Response('<html>private error</html>', { status: 500 })
      return json({ ...application, ...(response === 'wrong-course' ? { course: 99 } : { status: 'approved' }) })
    } })
    await assert.rejects(api.applyToCourse(7, { ...draft, course: 17 }))
    assert.equal(calls, 1)
  }
})

test('malformed membership, catalog and application records fail closed', async () => {
  for (const broken of ['membership', 'courses', 'applications']) {
    const api = createTutoringApi({ auth, fetchImpl: async (path) => {
      if (path.includes('membership')) return json({ university: broken === 'membership' ? 'preview' : 9 })
      if (path.includes('applications')) return json(broken === 'applications' ? [{ ...application, status: 'preview' }] : [])
      return json(broken === 'courses' ? [{ ...course, id: 'preview' }] : [course])
    } })
    await assert.rejects(api.applicationForm(7), { code: 'contract' })
  }
})

test('account switch during token refresh prevents submission under another identity', async () => {
  let userId = 7, calls = 0
  const api = createTutoringApi({ auth: { getSnapshot: () => ({ user: { id: userId } }), getAccessToken: async () => { userId = 8; return 'test-access' } }, fetchImpl: async () => { calls++; return json(application) } })
  await assert.rejects(api.applyToCourse(7, { ...draft, course: 17 }), { code: 'signin' })
  assert.equal(calls, 0)
})

test('submission blocks duplicate clicks through refresh and preserves success if refresh fails', async () => {
  const post = deferred(), reload = deferred()
  let reads = 0, posts = 0
  const store = createTutorApplications(7, { applicationForm: async () => ++reads === 1 ? form : reload.promise, applyToCourse: async () => { posts++; return post.promise } })
  await store.start()
  fill(store)
  const pending = store.submit()
  await store.submit()
  await store.refresh()
  assert.equal(posts, 1)
  assert.equal(reads, 1)
  assert.equal(store.getSnapshot().lastSubmission, null)
  assert.deepEqual(store.getSnapshot().applications, [])
  post.resolve(application)
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.equal(store.getSnapshot().submitting, true)
  assert.equal(store.getSnapshot().lastSubmission.id, 22)
  reload.reject(new Error('Refresh failed'))
  await pending
  assert.equal(store.getSnapshot().lastSubmission.id, 22)
  assert.equal(store.getSnapshot().phase, 'error')
  assert.equal(store.getSnapshot().submitting, false)
  store.stop()
})

test('successful submission reloads actual history; later refresh shows admin approval', async () => {
  let count = 0
  const store = createTutorApplications(7, {
    applicationForm: async () => ({ ...form, applications: ++count === 1 ? [] : [{ ...application, status: count === 2 ? 'pending' : 'approved' }] }),
    applyToCourse: async () => application,
  })
  await store.start()
  fill(store)
  await store.submit()
  assert.equal(store.getSnapshot().applications[0].status, 'pending')
  assert.equal(store.getSnapshot().draft.supporting_explanation, '')
  await store.refresh()
  assert.equal(store.getSnapshot().applications[0].status, 'approved')
  store.stop()
})

test('submission failure retains form and no optimistic application is added', async () => {
  const failure = new Error('Duplicate application')
  const store = createTutorApplications(7, { applicationForm: async () => form, applyToCourse: async () => { throw failure } })
  await store.start()
  fill(store)
  await store.submit()
  assert.deepEqual(store.getSnapshot().draft, draft)
  assert.equal(store.getSnapshot().error, failure)
  assert.deepEqual(store.getSnapshot().applications, [])
  assert.equal(store.getSnapshot().lastSubmission, null)
  store.stop()
})

test('account teardown clears draft and results and rejects a late previous-account submission', async () => {
  const post = deferred()
  let signal
  const store = createTutorApplications(7, { applicationForm: async () => form, applyToCourse: async (_id, _payload, incoming) => { signal = incoming; return post.promise } })
  await store.start()
  fill(store)
  const pending = store.submit()
  store.stop()
  assert.equal(signal.aborted, true)
  await store.start()
  post.resolve(application)
  await pending
  assert.equal(store.getSnapshot().lastSubmission, null)
  assert.equal(store.getSnapshot().draft.course, '')
  assert.deepEqual(store.getSnapshot().applications, [])
  store.stop()
})

test('superseded loads cannot restore stale courses or approval after restart', async () => {
  const first = deferred()
  let count = 0
  const store = createTutorApplications(7, { applicationForm: async () => ++count === 1 ? first.promise : { ...form, courses: [], applications: [] } })
  const old = store.start()
  store.stop()
  await store.start()
  first.resolve({ ...form, applications: [{ ...application, status: 'approved' }] })
  await old
  assert.deepEqual(store.getSnapshot().courses, [])
  assert.deepEqual(store.getSnapshot().applications, [])
  store.stop()
})

test('Create session reads fresh admin-approved IDs; signup and verification routes remain available', async () => {
  const api = createTutoringApi({ auth, fetchImpl: async (path) => path.includes('applications') ? json([{ ...application, status: 'approved' }]) : json([course]) })
  assert.deepEqual(await api.approvedCourses(7), [course])
  assert.equal(parseNavigation('/create-account').activePage, 'register')
  assert.equal(parseNavigation('/verify-student-email').activePage, 'verify')
  assert.equal(parseNavigation('/become-a-tutor').activePage, 'teach')
  assert.equal(safeSignInReturn('/become-a-tutor'), '/become-a-tutor')
})


test('only a successful application response signals account access to recheck', async () => {
  const notified = []
  const unsubscribe = subscribeTutorApplicationsChanged((id) => notified.push(id))
  try {
    for (const status of [400, 201]) {
      const api = createTutoringApi({ auth, fetchImpl: async () => json(status === 201 ? application : {}, status) })
      if (status === 400) { await assert.rejects(api.applyToCourse(7, { ...draft, course: 17 })); assert.deepEqual(notified, []) }
      else { await api.applyToCourse(7, { ...draft, course: 17 }); assert.deepEqual(notified, [7]) }
    }
  } finally { unsubscribe() }
})

 test('application form includes shared courses alongside the student university courses', async () => {
  const shared = { ...course, id: 88, university: null, university_name: null, title: 'Physics I' }
  const api = createTutoringApi({ auth, fetchImpl: async (path) => {
    if (path.includes('membership')) return json({ university: 9 })
    if (path.includes('applications')) return json([])
    return json([course, shared, { ...course, id: 89, university: 10 }])
  } })
  assert.deepEqual((await api.applicationForm(7)).courses, [course, shared])
})
