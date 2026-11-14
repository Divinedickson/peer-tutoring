import test from 'node:test'
import assert from 'node:assert/strict'
import { createSessionBrowser } from './sessionBrowser.js'

const session = { id: 21 }
const booking = { id: 31, session: 21, status: 'confirmed' }
function deferred() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('successful booking refreshes server availability and retains the confirmation', async () => {
  const calls = []
  const browser = createSessionBrowser(7, {
    sessions: async (userId) => { assert.equal(userId, 7); calls.push('GET'); return calls.length === 1 ? [session] : [] },
    bookSession: async (userId, id) => { assert.equal(userId, 7); assert.equal(id, 21); calls.push('POST'); return booking },
  })
  await browser.start()
  await browser.book(21)
  assert.deepEqual(calls, ['GET', 'POST', 'GET'])
  assert.deepEqual(browser.getSnapshot().lastBooking, booking)
  assert.deepEqual(browser.getSnapshot().sessions, [])
  assert.equal(browser.getSnapshot().phase, 'ready')
  assert.equal(browser.getSnapshot().pendingSession, null)
  browser.stop()
})

test('rapid clicks send only one booking, including while the post-booking refresh is pending', async () => {
  const post = deferred(), refresh = deferred()
  let posts = 0, gets = 0
  const browser = createSessionBrowser(7, {
    sessions: async () => ++gets === 1 ? [session] : refresh.promise,
    bookSession: async () => { posts++; return post.promise },
  })
  await browser.start()
  const first = browser.book(21)
  await browser.book(21)
  await browser.refresh()
  assert.equal(posts, 1)
  assert.equal(gets, 1)
  post.resolve(booking)
  await Promise.resolve()
  await Promise.resolve()
  await browser.book(21)
  assert.equal(posts, 1)
  refresh.resolve([session]) // Group stays bookable for other students.
  await first
  assert.deepEqual(browser.getSnapshot().sessions, [session])
  await browser.book(21)
  assert.equal(posts, 1)
  browser.stop()
})

test('refresh failure keeps a confirmed booking while clearing stale availability', async () => {
  let gets = 0
  const failure = new Error('Availability offline')
  const browser = createSessionBrowser(7, {
    sessions: async () => { if (++gets === 1) return [session]; throw failure },
    bookSession: async () => booking,
  })
  await browser.start()
  await browser.book(21)
  assert.deepEqual(browser.getSnapshot().lastBooking, booking)
  assert.equal(browser.getSnapshot().loadError, failure)
  assert.equal(browser.getSnapshot().bookingError, null)
  assert.deepEqual(browser.getSnapshot().sessions, [])
  browser.stop()
})

test('booking rejection is shown without a fake confirmation or automatic POST retry', async () => {
  let posts = 0
  const failure = Object.assign(new Error('Booking unavailable'), { code: 'validation' })
  const browser = createSessionBrowser(7, {
    sessions: async () => [session], bookSession: async () => { posts++; throw failure },
  })
  await browser.start()
  await browser.book(21)
  assert.equal(browser.getSnapshot().lastBooking, null)
  assert.equal(browser.getSnapshot().bookingError, failure)
  assert.equal(browser.getSnapshot().pendingSession, null)
  assert.equal(posts, 1)
  browser.stop()
})

test('empty, expired sign-in and permission failures stay distinct from a successful list', async () => {
  for (const code of ['signin', 'permission']) {
    const failure = Object.assign(new Error(code), { code })
    const browser = createSessionBrowser(7, { sessions: async () => { throw failure } })
    await browser.start()
    assert.equal(browser.getSnapshot().phase, 'error')
    assert.equal(browser.getSnapshot().loadError.code, code)
    assert.deepEqual(browser.getSnapshot().sessions, [])
    browser.stop()
  }
  const browser = createSessionBrowser(7, { sessions: async () => [] })
  await browser.start()
  assert.equal(browser.getSnapshot().phase, 'ready')
  assert.deepEqual(browser.getSnapshot().sessions, [])
  browser.stop()
})

test('account teardown aborts booking and clears all account-specific state; late replies are ignored', async () => {
  const post = deferred()
  let signal
  const browser = createSessionBrowser(7, {
    sessions: async () => [session], bookSession: async (_userId, _id, incoming) => { signal = incoming; return post.promise },
  })
  await browser.start()
  const pending = browser.book(21)
  browser.stop()
  assert.equal(signal.aborted, true)
  post.resolve(booking)
  await pending
  assert.deepEqual(browser.getSnapshot().sessions, [])
  assert.equal(browser.getSnapshot().lastBooking, null)
  assert.deepEqual(browser.getSnapshot().confirmed, {})
  const next = createSessionBrowser(8, { sessions: async (userId) => { assert.equal(userId, 8); return [] } })
  await next.start()
  assert.equal(next.getSnapshot().lastBooking, null)
  next.stop()
})

test('Strict Mode restart and superseded loads ignore stale responses', async () => {
  const first = deferred(), latest = deferred()
  let count = 0, firstSignal
  const browser = createSessionBrowser(7, { sessions: async (_userId, signal) => {
    if (++count === 1) { firstSignal = signal; return first.promise }
    return latest.promise
  } })
  const old = browser.start()
  browser.stop()
  const fresh = browser.start()
  latest.resolve([session])
  await fresh
  first.resolve([{ id: 99 }])
  await old
  assert.equal(firstSignal.aborted, true)
  assert.deepEqual(browser.getSnapshot().sessions, [session])
  browser.stop()
})
