import { notifyTutorApplicationsChanged } from './workspaceEvents.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspaceAccess, workspaceLinks, showWorkspace, watchWorkspaceAccess } from './workspaceAccess.js'
import { createTutoringApi } from './tutoringApi.js'
import { parseNavigation } from '../utils/navigation.js'
const course = { id: 4, university: 2 }
const result = (applications, courses = [course]) => ({ university: 2, courses, applications })
test('student, pending, approved and inactive-course access use API results', async () => {
  for (const [applications, courses, approved, pending] of [[[], [course], false, 0], [[{ course: 4, status: 'pending' }], [course], false, 1], [[{ course: 4, status: 'approved' }], [course], true, 0], [[{ course: 4, status: 'approved' }], [], false, 0]]) {
    const access = createWorkspaceAccess(7, { applicationForm: async (id) => { assert.equal(id, 7); return result(applications, courses) } })
    await access.start()
    assert.equal(access.getSnapshot().approved, approved)
    assert.equal(access.getSnapshot().pending, pending)
    access.stop()
  }
})
test('permission failures clear approval and refresh can detect revocation', async () => {
  let allowed = true
  const access = createWorkspaceAccess(7, { applicationForm: async () => { if (!allowed) throw Object.assign(new Error('Check school details'), { code: 'permission' }); return result([{ course: 4, status: 'approved' }]) } })
  await access.start(); assert.equal(access.getSnapshot().approved, true)
  allowed = false; await access.refresh(); assert.equal(access.getSnapshot().approved, false)
  assert.equal(access.getSnapshot().phase, 'error'); access.stop()
})

test('shared-course approval enables Tutoring but pending or ineligible courses do not', async () => {
  const shared = { id: 20, university: null }
  for (const [status, courses, expected] of [
    ['approved', [shared, course], true],
    ['pending', [shared, course], false],
    ['rejected', [shared, course], false],
    ['approved', [course], false],
  ]) {
    const access = createWorkspaceAccess(7, { applicationForm: async () => result([{ course: 20, status }], courses) })
    await access.start()
    assert.equal(access.getSnapshot().approved, expected)
    assert.equal(access.getSnapshot().pending, status === 'pending' ? 1 : 0)
    access.stop()
  }
})

test('shared approval flows through eligible courses, session creation, and owner history', async () => {
  const shared = { id: 20, university: null, university_name: null, code: 'PHYS101', title: 'Physics I' }
  const application = { id: 1, course: 20, grade: 'A', supporting_explanation: 'Course experience',
    status: 'approved', submitted_at: '2026-11-01T12:00:00Z', reviewed_at: '2026-11-02T12:00:00Z', review_note: '' }
  let saved
  const api = createTutoringApi({ auth: { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) },
    fetchImpl: async (path, options) => {
      assert.equal(options.headers.Authorization, 'Bearer test-access')
      let body
      if (path === '/api/universities/membership/') body = { university: 2 }
      else if (path === '/api/tutoring/applications/') body = [application]
      else if (path.startsWith('/api/tutoring/courses/')) body = [shared]
      else if (path === '/api/tutoring/sessions/' && options.method === 'POST') {
        saved = { ...JSON.parse(options.body), id: 42, status: 'scheduled', course_code: shared.code, course_title: shared.title }
        body = saved
      } else if (path === '/api/tutoring/sessions/mine/') body = saved ? [saved] : []
      else assert.fail(`Unexpected API path: ${path}`)
      return new Response(JSON.stringify(body), { status: options.method === 'POST' ? 201 : 200, headers: { 'Content-Type': 'application/json' } })
    } })
  const access = createWorkspaceAccess(7, api)
  await access.start()
  assert.equal(access.getSnapshot().approved, true)
  assert.equal(parseNavigation('/tutoring').activePage, 'tutoring')
  assert.equal(parseNavigation('/my-sessions').activePage, 'mySessions')
  assert.equal((await api.approvedCourses(7))[0].id, shared.id)
  const created = await api.createSession(7, { course: shared.id, topic: 'Motion', description: '',
    start_at: '2027-01-04T15:00:00Z', end_at: '2027-01-04T16:00:00Z',
    meeting_url: 'https://meet.google.com/format-only', session_type: 'one_on_one' })
  assert.equal((await api.mySessions(7))[0].id, created.id)
  access.stop()
})
test('late account response cannot restore approval after teardown', async () => {
  let resolve
  const access = createWorkspaceAccess(7, { applicationForm: () => new Promise((done) => { resolve = done }) })
  const pending = access.start(); access.stop(); resolve(result([{ course: 4, status: 'approved' }]))
  await pending; assert.equal(access.getSnapshot().approved, false)
})
test('navigation prioritizes learning and tutoring without inventing roles', () => {
  assert.deepEqual(workspaceLinks(true, false).slice(0, 2).map((row) => row.id), ['tutors', 'myBookings'])
  assert.deepEqual(workspaceLinks(true, true).map((row) => row.id), ['createSession', 'tutoring', 'mySessions'])
  assert.equal(workspaceLinks(false, false)[0].id, 'home')
})


test('workspace stays absent on public account pages and throughout restoration, even with a stale user', () => {
  for (const phase of ['checking', 'anonymous', 'unavailable']) {
    for (const user of [null, { id: 7 }]) {
      for (const page of ['home', 'register', 'signin', 'verify', 'tutors']) assert.equal(showWorkspace({ phase, user }, page), false)
    }
  }
  for (const page of ['home', 'register', 'signin', 'verify']) assert.equal(showWorkspace({ phase: 'authenticated', user: { id: 7 } }, page), false)
  for (const page of ['tutors', 'myBookings', 'teach', 'tutoring']) assert.equal(showWorkspace({ phase: 'authenticated', user: { id: 7 } }, page), true)
})

test('approval while away appears on visibility return or focus without a manual refresh', async () => {
  for (const eventName of ['visibilitychange', 'focus']) {
    const windowTarget = new EventTarget(), documentTarget = new EventTarget()
    documentTarget.visibilityState = 'visible'
    let status = 'pending', reads = 0
    const access = createWorkspaceAccess(7, { applicationForm: async () => { reads++; return result([{ course: 4, status }]) } })
    const stopWatching = watchWorkspaceAccess(access, 7, windowTarget, documentTarget)
    await access.start()
    assert.equal(access.getSnapshot().approved, false)
    documentTarget.visibilityState = 'hidden'; status = 'approved'
    documentTarget.dispatchEvent(new Event('visibilitychange'))
    assert.equal(reads, 1)
    documentTarget.visibilityState = 'visible'
    const updated = new Promise((resolve) => { const unsubscribe = access.subscribe(() => { if (access.getSnapshot().phase === 'ready') { unsubscribe(); resolve() } }) })
    ;(eventName === 'focus' ? windowTarget : documentTarget).dispatchEvent(new Event(eventName))
    await updated
    assert.equal(access.getSnapshot().approved, true)
    assert.equal(access.getSnapshot().pending, 0)
    stopWatching(); access.stop()
    windowTarget.dispatchEvent(new Event('focus')); documentTarget.dispatchEvent(new Event('visibilitychange'))
    assert.equal(reads, 2)
  }
})

test('application changes recheck only the matching account and stop on teardown', async () => {
  const windowTarget = new EventTarget(), documentTarget = new EventTarget()
  let reads = 0
  const access = createWorkspaceAccess(7, { applicationForm: async () => { reads++; return result([{ course: 4, status: 'pending' }]) } })
  await access.start()
  const stopWatching = watchWorkspaceAccess(access, 7, windowTarget, documentTarget)
  notifyTutorApplicationsChanged(8); assert.equal(reads, 1)
  notifyTutorApplicationsChanged(7); assert.equal(reads, 2)
  stopWatching(); access.stop(); notifyTutorApplicationsChanged(7); assert.equal(reads, 2)
})
