import { notifyTutorApplicationsChanged } from './workspaceEvents.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkspaceAccess, workspaceLinks, showWorkspace, watchWorkspaceAccess } from './workspaceAccess.js'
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
