import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers'
import { createTutoringApi } from './tutoringApi.js'
import { createBookingHistory } from './bookingHistory.js'
import { canCancelSession, createTutorSessionHistory } from './tutorSessionHistory.js'

const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const future = () => new Date(Date.now() + 86400000).toISOString()
const booking = { id: 40, session: 30, status: 'confirmed', session_status: 'scheduled', course_code: 'TEST101',
  course_title: 'Test course', topic: 'Cancellation test', tutor_name: 'Test tutor', session_type: 'group',
  start_at: '2099-01-01T15:00:00Z', end_at: '2099-01-01T16:00:00Z', meeting_url: 'https://meet.google.com/format-only' }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('cancellation POSTs use Bearer auth, numeric IDs, exact Django payloads and narrow results', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push([path, JSON.parse(options.body)])
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.equal(options.headers['Content-Type'], 'application/json')
    assert.equal(options.cache, 'no-store')
    return json({ id: path.includes('/bookings/') ? 40 : 30, status: 'cancelled', meeting_url: 'not retained', cancellation_reason: 'Test reason' })
  } })
  assert.deepEqual(await api.cancelBooking(7, 40), { id: 40, status: 'cancelled' })
  assert.deepEqual(await api.cancelSession(7, 30, '  Test reason  '), { id: 30, status: 'cancelled' })
  assert.deepEqual(calls, [
    ['/api/tutoring/bookings/40/cancel/', {}],
    ['/api/tutoring/sessions/30/cancel/', { reason: 'Test reason' }],
  ])
})

test('bad IDs and blank tutor reasons never send a request', async () => {
  let calls = 0
  const api = createTutoringApi({ auth, fetchImpl: async () => { calls++; return json({}) } })
  for (const id of ['30', 0, -1, 1.5, NaN]) {
    await assert.rejects(api.cancelBooking(7, id), { code: 'validation' })
    await assert.rejects(api.cancelSession(7, id, 'Reason'), { code: 'validation' })
  }
  for (const reason of ['', ' \n\t ', undefined, null, 42]) {
    await assert.rejects(api.cancelSession(7, 30, reason), { code: 'validation' })
  }
  assert.equal(calls, 0)
})

test('cancellation exposes Django detail/field errors and distinguishes expired auth and missing ownership', async () => {
  for (const [status, code] of [[400, 'validation'], [401, 'signin'], [403, 'permission'], [404, 'notfound']]) {
    const api = createTutoringApi({ auth, fetchImpl: async () => json({ detail: ['Server cancellation message'], reason: ['Server reason error'] }, status) })
    await assert.rejects(api.cancelSession(7, 30, 'Reason'), (error) => {
      assert.equal(error.code, code)
      if (status !== 401) {
        assert.equal(error.message, 'Server cancellation message')
        assert.equal(error.fields.reason, 'Server reason error')
      }
      return true
    })
    await assert.rejects(api.cancelBooking(7, 40), { code })
  }
})

test('unconfirmed or malformed cancellation responses do not claim success', async () => {
  for (const data of [null, {}, { id: 40, status: 'confirmed' }, { id: 99, status: 'cancelled' }]) {
    const api = createTutoringApi({ auth, fetchImpl: async () => json(data) })
    await assert.rejects(api.cancelBooking(7, 40), { code: 'contract' })
    await assert.rejects(api.cancelSession(7, 30, 'Reason'), { code: 'contract' })
  }
})

test('uncertain cancellation is never automatically retried and instructs a history refresh', async () => {
  for (const response of ['network', 'html', 'server']) {
    let calls = 0
    const api = createTutoringApi({ auth, fetchImpl: async () => {
      calls++
      if (response === 'network') throw new TypeError('Offline')
      if (response === 'html') return new Response('<html>internal details</html>', { status: 500 })
      return json({}, 500)
    } })
    await assert.rejects(api.cancelBooking(7, 40), (error) => {
      assert.equal(error.code, 'unavailable')
      assert.match(error.message, /Refresh your history/)
      assert.doesNotMatch(error.message, /internal details/)
      return true
    })
    assert.equal(calls, 1)
  }
})

test('account changes during auth refresh or POST response cannot leak cancellation results', async () => {
  let userId = 7, calls = 0
  const api = createTutoringApi({ auth: { getSnapshot: () => ({ user: { id: userId } }), getAccessToken: async () => { userId = 8; return 'test-access' } }, fetchImpl: async () => { calls++; return json({}) } })
  await assert.rejects(api.cancelBooking(7, 40), { code: 'signin' })
  assert.equal(calls, 0)
  userId = 7
  const late = createTutoringApi({ auth: { ...auth, getSnapshot: () => ({ user: { id: userId } }) }, fetchImpl: async () => {
    userId = 8
    return json({ id: 30, status: 'cancelled' })
  } })
  await assert.rejects(late.cancelSession(7, 30, 'Reason'), { code: 'signin' })
})

test('cancelled history records never expose meeting access, even if a stale URL is supplied', async (context) => {
  context.mock.method(Date, 'now', () => Date.parse(booking.start_at))
  const api = createTutoringApi({ auth, fetchImpl: async () => json([
    { ...booking, status: 'cancelled' },
    { ...booking, session_status: 'cancelled' },
    booking,
  ]) })
  const rows = await api.myBookings(7)
  assert.equal(rows[0].meeting_url, undefined)
  assert.equal(rows[1].meeting_url, undefined)
  assert.equal(rows[2].meeting_url, booking.meeting_url)
})

// Run the same race/error expectations for both account-scoped histories.
for (const kind of ['booking', 'session']) {
  const key = kind === 'booking' ? 'bookings' : 'sessions'
  const readMethod = kind === 'booking' ? 'myBookings' : 'mySessions'
  const cancelMethod = kind === 'booking' ? 'cancelBooking' : 'cancelSession'
  const create = kind === 'booking' ? createBookingHistory : createTutorSessionHistory
  const record = () => kind === 'booking' ? { ...booking } : { id: 30, status: 'scheduled', start_at: future() }

  test(`${kind}: status stays unchanged until POST succeeds, duplicate clicks block, then history reloads`, async () => {
    const original = record(), post = deferred(), reload = deferred()
    let reads = 0, posts = 0
    const history = create(7, {
      [readMethod]: async () => ++reads === 1 ? [original] : reload.promise,
      [cancelMethod]: async (userId, id) => { assert.equal(userId, 7); assert.equal(id, original.id); posts++; return post.promise },
    })
    await history.start()
    const pending = history.cancel(original.id, 'Test reason')
    assert.equal(history.getSnapshot()[key][0].status, original.status)
    assert.equal(history.getSnapshot().lastCancellation, null)
    assert.equal(history.getSnapshot().pendingCancellation, original.id)
    await history.cancel(original.id, 'Again')
    await history.refresh()
    assert.equal(posts, 1)
    assert.equal(reads, 1)
    post.resolve({ id: original.id, status: 'cancelled' })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(reads, 2)
    assert.deepEqual(history.getSnapshot()[key], [])
    const cancelled = { ...original, status: 'cancelled' }
    delete cancelled.meeting_url
    reload.resolve([cancelled])
    assert.equal(await pending, true)
    assert.equal(history.getSnapshot()[key][0].status, 'cancelled')
    assert.equal(history.getSnapshot()[key][0].meeting_url, undefined)
    assert.equal(history.getSnapshot().pendingCancellation, null)
    assert.equal(history.getSnapshot().lastCancellation.id, original.id)
    history.stop()
  })

  test(`${kind}: Django rejection preserves history and allows a deliberate retry`, async () => {
    const original = record(), failure = Object.assign(new Error('Server error'), { code: 'validation' })
    let reads = 0, posts = 0
    const history = create(7, {
      [readMethod]: async () => { reads++; return [original] },
      [cancelMethod]: async () => { posts++; throw failure },
    })
    await history.start()
    assert.equal(await history.cancel(original.id, 'Keep this reason'), false)
    assert.deepEqual(history.getSnapshot()[key], [original])
    assert.equal(history.getSnapshot().error, failure)
    assert.equal(history.getSnapshot().lastCancellation, null)
    assert.equal(history.getSnapshot().pendingCancellation, null)
    assert.equal(reads, 1)
    await history.cancel(original.id, 'Keep this reason')
    assert.equal(posts, 2)
    history.stop()
  })

  test(`${kind}: successful cancellation survives reload failure without restoring stale history`, async () => {
    const original = record()
    let reads = 0
    const history = create(7, {
      [readMethod]: async () => { if (++reads > 1) throw new Error('Reload failed'); return [original] },
      [cancelMethod]: async () => ({ id: original.id, status: 'cancelled' }),
    })
    await history.start()
    assert.equal(await history.cancel(original.id, 'Reason'), true)
    assert.equal(history.getSnapshot().lastCancellation.id, original.id)
    assert.deepEqual(history.getSnapshot()[key], [])
    assert.equal(history.getSnapshot().phase, 'error')
    assert.equal(history.getSnapshot().error.message, 'Reload failed')
    history.stop()
  })

  test(`${kind}: teardown aborts POST and ignores stale success after restarting`, async () => {
    const original = record(), post = deferred()
    let signal, reads = 0
    const history = create(7, {
      [readMethod]: async () => ++reads === 1 ? [original] : [],
      [cancelMethod]: async (...args) => { signal = args.at(-1); return post.promise },
    })
    await history.start()
    const pending = history.cancel(original.id, 'Reason')
    history.stop()
    assert.equal(signal.aborted, true)
    assert.deepEqual(history.getSnapshot()[key], [])
    await history.start()
    post.resolve({ id: original.id, status: 'cancelled' })
    assert.equal(await pending, false)
    assert.equal(history.getSnapshot().lastCancellation, null)
    assert.equal(reads, 2)
    assert.deepEqual(history.getSnapshot()[key], [])
    history.stop()
  })
}

test('student cancellation allows past confirmed records without university eligibility gating', async () => {
  let posts = 0
  const history = createBookingHistory(7, { myBookings: async () => [booking], cancelBooking: async () => { posts++; return { id: 40, status: 'cancelled' } } })
  await history.start()
  await history.cancel(40)
  assert.equal(posts, 1)
  history.stop()
})

test('tutor cancellation offers only upcoming scheduled records and rechecks reason before POST', async () => {
  const now = Date.parse('2030-01-01T10:00:00Z')
  assert.equal(canCancelSession({ status: 'scheduled', start_at: '2030-01-01T10:00:01Z' }, now), true)
  assert.equal(canCancelSession({ status: 'scheduled', start_at: '2030-01-01T10:00:00Z' }, now), false)
  assert.equal(canCancelSession({ status: 'scheduled', start_at: '2020-01-01T10:00:00Z' }, now), false)
  for (const status of ['cancelled', 'expired']) assert.equal(canCancelSession({ status, start_at: '2030-01-02T10:00:00Z' }, now), false)
  let posts = 0
  const history = createTutorSessionHistory(7, {
    mySessions: async () => [{ id: 30, status: 'scheduled', start_at: future() }],
    cancelSession: async () => { posts++; return { id: 30, status: 'cancelled' } },
  })
  await history.start()
  await history.cancel(30, ' \n ')
  assert.equal(history.getSnapshot().error.code, 'validation')
  assert.equal(posts, 0)
  await history.cancel(30, 'Reason')
  assert.equal(posts, 1)
  history.stop()
})
