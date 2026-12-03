import test from 'node:test'
import assert from 'node:assert/strict'
import { createTutoringApi } from './tutoringApi.js'

const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const auth = { getAccessToken: async () => 'test-access', getSnapshot: () => ({ user: { id: 7 } }) }

test('approved courses join real numeric IDs and omit pending, rejected and unavailable courses', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push({ path, options })
    return response(path.includes('applications') ? [
      { course: 1, status: 'approved' }, { course: 2, status: 'pending' },
      { course: 3, status: 'rejected' }, { course: 4, status: 'approved' },
    ] : [{ id: 1, code: 'TEST101', title: 'Test course' }, { id: 2 }, { id: 3 }])
  } })
  assert.deepEqual(await api.approvedCourses(7), [{ id: 1, code: 'TEST101', title: 'Test course' }])
  assert.deepEqual(calls.map((call) => call.path).sort(), ['/api/tutoring/applications/', '/api/tutoring/courses/'])
  for (const { options } of calls) {
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.equal(options.method, 'GET')
    assert.equal(options.credentials, 'same-origin')
  }
})

test('empty approved courses and malformed catalog responses are distinct', async () => {
  assert.deepEqual(await createTutoringApi({ auth, fetchImpl: async () => response([]) }).approvedCourses(7), [])
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response({ results: [] }) }).approvedCourses(7), { code: 'contract' })
})

test('creation sends one authenticated POST and returns the server session ID', async () => {
  let calls = 0
  const payload = { course: 12, topic: 'Review', description: '', start_at: '2027-01-04T15:00:00.000Z', end_at: '2027-01-04T16:00:00.000Z', meeting_url: 'https://meet.google.com/format-only', session_type: 'group' }
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls++
    assert.equal(path, '/api/tutoring/sessions/')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.deepEqual(JSON.parse(options.body), payload)
    return response({ id: 42, status: 'scheduled' }, 201)
  } })
  assert.equal((await api.createSession(7, payload)).id, 42)
  assert.equal(calls, 1)
})

test('Django field, non-field and permission messages stay actionable', async () => {
  for (const [body, status, code, message] of [
    [{ topic: ['Required.'], meeting_url: ['Invalid meeting URL.'] }, 400, 'validation', 'Check the highlighted fields and your current tutoring eligibility.'],
    [{ non_field_errors: ['Daily limit reached.'] }, 400, 'validation', 'Daily limit reached.'],
    [{ detail: 'Current verified university eligibility is required.' }, 403, 'permission', 'Current verified university eligibility is required.'],
  ]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response(body, status) }).createSession(7, {}), (error) => {
      assert.equal(error.code, code)
      assert.equal(error.message, message)
      if (body.topic) assert.equal(error.fields.topic, 'Required.')
      return true
    })
  }
})

test('server time validation stays attached to the end field', async () => {
  for (const message of ['End time must be after the start time.', 'Sessions must be 30–90 minutes long.']) {
    const api = createTutoringApi({ auth, fetchImpl: async () => response({ end_at: [message] }, 400) })
    await assert.rejects(api.createSession(7, {}), (error) => {
      assert.equal(error.code, 'validation')
      assert.deepEqual(error.fields, { end_at: message })
      return true
    })
  }
})

test('expired sign-in is controlled without automatically replaying a POST', async () => {
  let calls = 0
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => { calls++; return response({}, 401) } }).createSession(7, {}), { code: 'signin' })
  assert.equal(calls, 1)
  await assert.rejects(createTutoringApi({ auth: { ...auth, getAccessToken: async () => { throw Object.assign(new Error(), { code: 'expired' }) } } }).approvedCourses(7), { code: 'signin' })
})

test('account changes during refresh cannot submit a previous account draft', async () => {
  let userId = 7
  let sent = false
  const api = createTutoringApi({ auth: {
    getSnapshot: () => ({ user: { id: userId } }),
    getAccessToken: async () => { userId = 8; return 'different-account-access' },
  }, fetchImpl: async () => { sent = true; return response({}) } })
  await assert.rejects(api.createSession(7, {}), { code: 'signin' })
  assert.equal(sent, false)
})

test('aborted loads and late responses from another account cannot populate the form', async () => {
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(createTutoringApi({ auth }).approvedCourses(7, controller.signal), { code: 'aborted' })
  let userId = 7
  const api = createTutoringApi({ auth: { ...auth, getSnapshot: () => ({ user: { id: userId } }) }, fetchImpl: async () => {
    userId = 8
    return response({ id: 42, status: 'scheduled' }, 201)
  } })
  await assert.rejects(api.createSession(7, {}), { code: 'signin' })
})

test('network uncertainty, HTML errors and malformed success never claim a saved session', async () => {
  for (const fetchImpl of [
    async () => { throw new TypeError('network failed') },
    async () => new Response('<html>internal trace</html>', { status: 500 }),
    async () => response({ detail: 'Saved' }, 201),
  ]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl }).createSession(7, {}), (error) => {
      assert.ok(['unavailable', 'contract'].includes(error.code))
      assert.ok(!error.message.includes('internal trace'))
      return true
    })
  }
})

test('timeouts abort the network request', async () => {
  const api = createTutoringApi({ auth, timeoutMs: 5, fetchImpl: (_path, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
  }) })
  await assert.rejects(api.createSession(7, {}), { code: 'unavailable' })
})

const liveSession = { id: 21, tutor: 9, course: 12, university: 1, course_code: 'TEST101', course_title: 'Test course', topic: 'Practice',
  tutor_name: 'Test tutor', university_name: 'Test university', start_at: '2020-01-01T15:00:00Z',
  end_at: '2020-01-01T16:00:00Z', session_type: 'group', capacity: 4 }

test('live browsing uses only authenticated Django results without local cutoff or seat calculations', async () => {
  const calls = []
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls.push(path)
    assert.equal(options.method, 'GET')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    return response([liveSession])
  } })
  const sessions = await api.sessions(7)
  assert.deepEqual(calls, ['/api/tutoring/sessions/'])
  assert.equal(sessions[0].id, 21)
  assert.equal(sessions[0].start_at, liveSession.start_at) // Server decides the window, not Date.now().
  assert.ok(!Object.hasOwn(sessions[0], 'capacity'))
  assert.ok(!Object.hasOwn(sessions[0], 'availableSeats'))
})

test('empty live responses stay empty and malformed lists never become sample sessions', async () => {
  assert.deepEqual(await createTutoringApi({ auth, fetchImpl: async () => response([]) }).sessions(7), [])
  for (const data of [{ results: [] }, [{ ...liveSession, id: 'sample-id' }], [{ ...liveSession, start_at: '2027-01-01T10:00' }]]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response(data) }).sessions(7), { code: 'contract' })
  }
})

test('booking posts only the numeric session ID and retains only confirmation fields', async () => {
  let calls = 0
  const api = createTutoringApi({ auth, fetchImpl: async (path, options) => {
    calls++
    assert.equal(path, '/api/tutoring/bookings/')
    assert.equal(options.method, 'POST')
    assert.equal(options.headers.Authorization, 'Bearer test-access')
    assert.deepEqual(JSON.parse(options.body), { session: 21 })
    return response({ id: 31, session: 21, status: 'confirmed', meeting_url: 'private-field', student: 7 }, 201)
  } })
  assert.deepEqual(await api.bookSession(7, 21), { id: 31, session: 21, status: 'confirmed' })
  for (const id of ['21', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(api.bookSession(7, id), { code: 'validation' })
  assert.equal(calls, 1)
})

test('booking errors preserve Django session, eligibility and capacity messages', async () => {
  for (const [body, status, code] of [
    [{ session: ['Select an available session.'] }, 400, 'validation'],
    [{ non_field_errors: ['Booking unavailable. Check eligibility, availability, and your commitments.'] }, 400, 'validation'],
    [{ detail: 'Current verified university eligibility is required.' }, 403, 'permission'],
    [{ detail: 'Token is invalid or expired' }, 401, 'signin'],
  ]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response(body, status) }).bookSession(7, 21), (error) => {
      assert.equal(error.code, code)
      if (body.session) assert.equal(error.fields.session, body.session[0])
      if (body.non_field_errors) assert.equal(error.message, body.non_field_errors[0])
      if (status === 403) assert.equal(error.message, body.detail)
      return true
    })
  }
})

test('booking must return a matching confirmed record, and failed POSTs are never replayed', async () => {
  for (const data of [{ id: 31, session: 22, status: 'confirmed' }, { id: 31, session: 21, status: 'pending' }]) {
    await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => response(data, 201) }).bookSession(7, 21), { code: 'contract' })
  }
  let calls = 0
  await assert.rejects(createTutoringApi({ auth, fetchImpl: async () => { calls++; throw new TypeError('network') } }).bookSession(7, 21), (error) => {
    assert.match(error.message, /whether your booking was saved/)
    return true
  })
  assert.equal(calls, 1)
})

test('an account switch during token refresh prevents booking under the new account', async () => {
  let userId = 7
  let calls = 0
  const api = createTutoringApi({ auth: {
    getSnapshot: () => ({ user: { id: userId } }), getAccessToken: async () => { userId = 8; return 'test-access' },
  }, fetchImpl: async () => { calls++; return response({}) } })
  await assert.rejects(api.bookSession(7, 21), { code: 'signin' })
  assert.equal(calls, 0)
})
