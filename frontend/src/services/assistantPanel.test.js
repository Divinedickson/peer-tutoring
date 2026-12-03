import test from 'node:test'
import assert from 'node:assert/strict'
import { createAssistantApi as makeAssistantApi } from './assistantApi.js'
import { createAssistantPanel } from './assistantPanel.js'

const createAssistantApi = (options) => makeAssistantApi({ auth: { getSnapshot: () => ({ user: { id: 1 } }), getAccessToken: async () => 'placeholder' }, ...options })

test('session search attaches the existing JWT and rejects an account switch', async () => {
  let user = { id: 1 }
  let switchAccount = false
  const api = createAssistantApi({
    auth: { getSnapshot: () => ({ user }), getAccessToken: async () => 'test-placeholder' },
    fetchImpl: async (_url, options) => {
      assert.equal(options.headers.Authorization, 'Bearer test-placeholder')
      if (switchAccount) user = { id: 2 }
      return new Response(JSON.stringify({ reply: 'Sessions' }))
    },
  })
  assert.equal(await api.ask('Any tutoring available for TEST101?'), 'Sessions')
  switchAccount = true
  await assert.rejects(api.ask('Find sessions for TEST101'), /Could not get a reply/)
})

test('signed-out search shows the server sign-in reply', async () => {
  const api = createAssistantApi({
    auth: { getSnapshot: () => ({ user: null }) },
    fetchImpl: async () => new Response(JSON.stringify({ reply: 'Sign in to search for tutoring sessions.' }), { status: 401 }),
  })
  await assert.rejects(api.ask('Find sessions for TEST101'), /sign in again/)
})

test('assistant uses the existing relative API setup and reads only reply', async () => {
  const api = createAssistantApi({ fetchImpl: async (url, options) => {
    assert.equal(url, '/api/assistant/chat/')
    assert.equal(options.method, 'POST')
    assert.equal(options.mode, 'same-origin')
    assert.equal(options.headers['Content-Type'], 'application/json')
    assert.deepEqual(JSON.parse(options.body), { message: 'How do I become a tutor?' })
    return new Response(JSON.stringify({ reply: 'Server reply', ignored: true }))
  } })
  assert.equal(await api.ask('How do I become a tutor?'), 'Server reply')
})

test('HTTP, network, JSON and invalid reply failures produce a clear error', async () => {
  for (const fetchImpl of [
    async () => new Response('{}', { status: 400 }),
    async () => new Response('{}', { status: 503 }),
    async () => { throw new Error('Offline') },
    async () => new Response('not json'),
    ...[{}, { reply: 123 }, { reply: ' ' }].map((body) => async () => new Response(JSON.stringify(body))),
  ]) await assert.rejects(createAssistantApi({ fetchImpl }).ask('question'), /Could not get a reply/)
})

test('a timeout aborts the request so the form can recover', async () => {
  const api = createAssistantApi({ timeoutMs: 5, fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Timeout')), { once: true })
  }) })
  await assert.rejects(api.ask('question'), /Could not get a reply/)
})

test('multiple turns stay ordered, duplicate clicks blocked, failed replies retry without duplicate messages', async () => {
  let complete, fail = false
  const panel = createAssistantPanel({ ask: (question) => fail ? Promise.reject(new Error('offline')) : new Promise((resolve) => { complete = () => resolve(`Reply to ${question}`) }) })
  panel.start()
  await panel.send()
  assert.equal(panel.getSnapshot().messages.length, 0)
  panel.setQuestion('first')
  const first = panel.send()
  await panel.send()
  assert.equal(panel.getSnapshot().messages.length, 1)
  complete(); await first
  panel.setQuestion('second'); fail = true; await panel.send()
  assert.equal(panel.getSnapshot().messages.length, 3)
  assert.ok(panel.getSnapshot().failed)
  fail = false
  const retry = panel.retry(); complete(); await retry
  assert.deepEqual(panel.getSnapshot().messages.map(({ role, text }) => [role, text]), [
    ['student', 'first'], ['assistant', 'Reply to first'], ['student', 'second'], ['assistant', 'Reply to second'],
  ])
})

test('account unmount clears transcript and ignores late replies after restart', async () => {
  let complete
  const panel = createAssistantPanel({ ask: () => new Promise((resolve) => { complete = resolve }) })
  panel.start(); panel.setQuestion('private'); const pending = panel.send()
  panel.stop(); panel.start(); complete('old reply'); await pending
  assert.deepEqual(panel.getSnapshot().messages, [])
  assert.equal(panel.getSnapshot().question, '')
})

test('drawer carries only ordered course candidates and timezone across a selection, and clears them on reset', async () => {
  const bodies = []
  const api = createAssistantApi({ fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body)
    bodies.push(body)
    return new Response(JSON.stringify(bodies.length === 1
      ? { reply: '1. Python intro\n2. Python structures', context: { candidate_course_ids: [11, 22] } }
      : { reply: 'Python structures tomorrow' }))
  } })
  const panel = createAssistantPanel(api)
  panel.start(); panel.setQuestion('Find me a Python tutor'); await panel.send()
  assert.deepEqual(panel.getSnapshot().context.candidate_course_ids, [11, 22])
  panel.setQuestion('the second one, tomorrow'); await panel.send()
  assert.deepEqual(bodies[1], { message: 'the second one, tomorrow', context: {
    candidate_course_ids: [11, 22], displayed_session_ids: [], timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } })
  assert.equal(panel.getSnapshot().messages[3].text, 'Python structures tomorrow')
  panel.stop(); panel.start()
  assert.deepEqual(panel.getSnapshot().context.candidate_course_ids, [])
  assert.deepEqual(panel.getSnapshot().messages, [])
})

test('guidance context reaches follow-ups and clears with the account conversation', async () => {
  const bodies = []
  const api = createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify({ reply: 'Open My Bookings.', context: { guidance_topic: 'meeting' } }))
  } })
  const panel = createAssistantPanel(api)
  panel.start(); panel.setQuestion('Where is my meeting link?'); await panel.send()
  panel.setQuestion('Why cannot I join yet?'); await panel.send()
  assert.equal(bodies[1].context.guidance_topic, 'meeting')
  panel.stop(); panel.start()
  assert.equal(panel.getSnapshot().context.guidance_topic, undefined)
  panel.setQuestion('Hello'); await panel.send()
  assert.equal(bodies[2].context.guidance_topic, undefined)
})

test('unrecognized guidance topics fail closed', async () => {
  const api = createAssistantApi({ fetchImpl: async () => new Response(JSON.stringify({
    reply: 'Response', context: { guidance_topic: 'private-account-data' },
  })) })
  await assert.rejects(api.ask('Hello', undefined, { timezone: 'UTC' }), /Could not get a reply/)
})

test('clarification and failure replies retain server context and a chosen date for the next turn', async () => {
  const bodies = []
  const api = createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify({ reply: 'Which course would you like?',
      context: { candidate_course_ids: [11, 22], date: '2027-01-02' } }))
  } })
  const panel = createAssistantPanel(api)
  panel.start(); panel.setQuestion('Help me choose'); await panel.send()
  panel.setQuestion('the latter option'); await panel.send()
  assert.deepEqual(bodies[1].context.candidate_course_ids, [11, 22])
  assert.equal(bodies[1].context.date, '2027-01-02')
  assert.equal(Object.hasOwn(bodies[1], 'messages'), false)
  panel.stop()
  assert.equal(panel.getSnapshot().context.date, undefined)
})


test('assistant permission and sign-in failures give next steps without raw response details', async () => {
  for (const [status, message] of [[401, /sign in again/], [403, /school details/], [429, /wait a moment/]]) {
    const api = createAssistantApi({ fetchImpl: async () => new Response(JSON.stringify({ detail: 'internal diagnostics' }), { status }) })
    await assert.rejects(api.ask('Find tutoring sessions'), message)
  }
})

test('full-course clarification survives turns and dismissal clears it', async () => {
  const bodies = []
  const responses = [
    { reply: 'What is the full course name?', context: { candidate_course_ids: [], awaiting_course_name: true, unknown_course: 'CRK' } },
    { reply: 'That course is missing.', context: { candidate_course_ids: [], unknown_course: 'Christian Religious Knowledge' } },
    { reply: 'No problem!', context: { candidate_course_ids: [] } },
  ]
  const api = createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify(responses.shift()))
  } })
  const panel = createAssistantPanel(api)
  panel.start()
  for (const question of ['CRK', 'Christian Religious Knowledge', 'no never mind thanks']) {
    panel.setQuestion(question)
    await panel.send()
  }
  assert.equal(bodies[1].context.awaiting_course_name, true)
  assert.equal(bodies[2].context.unknown_course, 'Christian Religious Knowledge')
  assert.equal(panel.getSnapshot().context.awaiting_course_name, undefined)
  assert.equal(panel.getSnapshot().context.unknown_course, undefined)
  panel.stop()
})

test('semantic search context carries the last question and time filters, then dismissal clears them', async () => {
  const bodies = []
  const responses = [
    { reply: 'Which course would you like?', context: { candidate_course_ids: [11, 22], search_active: true, last_question: 'Which course would you like?' } },
    { reply: 'Which listed course should use that time preference?', context: {
      candidate_course_ids: [11, 22], search_active: true, last_question: 'Which listed course should use that time preference?',
      date: '2027-01-04', time_from: '12:30', time_until: '18:00',
    } },
    { reply: 'No problem!', context: { candidate_course_ids: [], search_active: false } },
    { reply: 'Which course are you looking for? Enter a course name or code.', context: { candidate_course_ids: [], search_active: false } },
  ]
  const panel = createAssistantPanel(createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify(responses.shift()))
  } }))
  panel.start()
  for (const question of ['Find me a Python tutor', 'anything later this afternoon?', "I will look another time", '2']) {
    panel.setQuestion(question); await panel.send()
  }
  assert.equal(bodies[1].context.last_question, 'Which course would you like?')
  assert.equal(bodies[2].context.time_from, '12:30')
  assert.equal(bodies[2].context.time_until, '18:00')
  assert.equal(bodies[3].context.search_active, false)
  assert.deepEqual(bodies[3].context.candidate_course_ids, [])
  for (const field of ['last_question', 'date', 'time_from', 'time_until']) {
    assert.equal(bodies[3].context[field], undefined)
  }
  assert.equal(Object.hasOwn(bodies[2], 'messages'), false)
  panel.stop()
  assert.equal(panel.getSnapshot().context.search_active, undefined)
})

test('invalid question or time context is rejected', async () => {
  for (const context of [{ last_question: 3 }, { time_from: '25:00' }, { search_active: 'yes' }, { broad_search: 'yes' }]) {
    const api = createAssistantApi({ fetchImpl: async () => new Response(JSON.stringify({ reply: 'Question', context })) })
    await assert.rejects(api.ask('help', undefined, { timezone: 'UTC' }), /Could not get a reply/)
  }
})

test('explicit broad-search scope persists for refinement and disappears on a named search', async () => {
  const bodies = []
  const responses = [
    { reply: 'Available sessions', context: { candidate_course_ids: [], search_active: true, broad_search: true } },
    { reply: 'No Finance sessions', context: { candidate_course_ids: [9], search_active: true } },
    { reply: 'No Finance sessions tomorrow', context: { candidate_course_ids: [9], search_active: true } },
  ]
  const panel = createAssistantPanel(createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify(responses.shift()))
  } }))
  panel.start()
  for (const question of ['What are available sessions?', 'I need a finance tutor', 'tomorrow']) {
    panel.setQuestion(question); await panel.send()
  }
  assert.equal(bodies[1].context.broad_search, true)
  assert.equal(bodies[2].context.broad_search, undefined)
  assert.deepEqual(bodies[2].context.candidate_course_ids, [9])
  panel.stop()
})

test('displayed session IDs survive follow-ups separately from courses and are replaced or cleared', async () => {
  const bodies = []
  const responses = [
    { reply: '1. CS101 tomorrow\n2. CS101 Friday', context: { candidate_course_ids: [7], displayed_session_ids: [81, 82] } },
    { reply: 'Which session do you mean?', context: { candidate_course_ids: [7], displayed_session_ids: [81, 82], awaiting_session_reference: true } },
    { reply: 'CS101 starts Friday.', context: { candidate_course_ids: [7], displayed_session_ids: [81, 82] } },
    { reply: '1. Chemistry today', context: { candidate_course_ids: [], displayed_session_ids: [91], date: '2026-12-01', broad_search: true } },
    { reply: 'No problem!', context: { candidate_course_ids: [], displayed_session_ids: [], search_active: false } },
  ]
  const panel = createAssistantPanel(createAssistantApi({ fetchImpl: async (_url, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response(JSON.stringify(responses.shift()))
  } }))
  panel.start()
  for (const question of ['Find sessions for CS101', 'When does that start?', '2', 'Any available sessions for today?', "I'll look another time"]) {
    panel.setQuestion(question); await panel.send()
  }
  assert.deepEqual(bodies[1].context.candidate_course_ids, [7])
  assert.deepEqual(bodies[1].context.displayed_session_ids, [81, 82])
  assert.equal(bodies[2].context.awaiting_session_reference, true)
  assert.equal(bodies[3].context.awaiting_session_reference, undefined)
  assert.deepEqual(bodies[4].context.displayed_session_ids, [91])
  assert.deepEqual(panel.getSnapshot().context.displayed_session_ids, [])
  assert.equal(panel.getSnapshot().context.awaiting_session_reference, undefined)
  assert.equal(Object.hasOwn(bodies[1], 'messages'), false)
  assert.equal(Object.hasOwn(bodies[1].context, 'start_at'), false)
  panel.stop()
})

test('account reset clears displayed results and ignores a late result list', async () => {
  let finish
  const panel = createAssistantPanel({ ask: async () => new Promise((resolve) => { finish = resolve }) })
  panel.start(); panel.setQuestion('Find sessions'); const request = panel.send()
  panel.stop(); panel.start()
  finish({ reply: 'Old account results', context: { candidate_course_ids: [7], displayed_session_ids: [81], awaiting_session_reference: true } })
  await request
  assert.deepEqual(panel.getSnapshot().context.displayed_session_ids, [])
  assert.equal(panel.getSnapshot().context.awaiting_session_reference, undefined)
  assert.deepEqual(panel.getSnapshot().messages, [])
  panel.setQuestion('Find sessions'); const next = panel.send()
  finish({ reply: 'New results', context: { candidate_course_ids: [8], displayed_session_ids: [92] } })
  await next
  assert.deepEqual(panel.getSnapshot().context.displayed_session_ids, [92])
  panel.stop()
  assert.deepEqual(panel.getSnapshot().context.displayed_session_ids, [])
})

test('invalid result references and clarification flags are rejected', async () => {
  for (const context of [
    ...[[true], ['1'], [0], [1, 1], [1, 2, 3, 4], 1].map((ids) => ({ displayed_session_ids: ids })),
    { awaiting_session_reference: 'yes' },
  ]) {
    const api = createAssistantApi({ fetchImpl: async () => new Response(JSON.stringify({ reply: 'Question', context })) })
    await assert.rejects(api.ask('Is it today?', undefined, { timezone: 'America/New_York' }), /Could not get a reply/)
  }
})
