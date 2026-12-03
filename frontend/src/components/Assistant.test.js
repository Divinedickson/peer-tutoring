import test from 'node:test'
import { assistantAccess, handleAssistantEnter } from '../utils/assistantAccess.js'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { defaultNavigation, navigationHref, parseNavigation, safeSignInReturn } from '../utils/navigation.js'

test('Assistant has a reloadable route without placing questions in the URL', () => {
  assert.equal(navigationHref({ ...defaultNavigation, activePage: 'assistant' }), '/assistant')
  assert.equal(parseNavigation('/assistant').activePage, 'assistant')
  assert.equal(safeSignInReturn('/assistant'), '/assistant')
})

test('private assistant guard, ordered plain-text chat and retry UI', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { AssistantForm, default: Assistant } = await server.ssrLoadModule('/src/components/Assistant.jsx')
    assert.equal(assistantAccess({ phase: 'checking', user: null }), 'checking')
    assert.equal(assistantAccess({ phase: 'anonymous', user: null }), 'signin')
    assert.equal(assistantAccess({ phase: 'authenticated', user: { id: 1 } }), 'allowed')
    const initial = { question: '', messages: [], error: '', pending: false, failed: null }
    const render = (patch) => renderToStaticMarkup(createElement(AssistantForm, { state: { ...initial, ...patch } }))
    for (const prompt of ['What tutoring sessions are available?', 'Find a Python tutor', 'How do I book a session?']) {
      assert.ok(render({}).includes(`>${prompt}</button>`))
    }
    assert.match(render({}), /aria-label="Send message" disabled=""/)
    assert.match(render({}), /<textarea/)
    assert.match(render({}), /Hi! I can help you find tutoring sessions, learn how to book, or learn how to become a tutor/)
    assert.match(render({}), /Try asking/)
    assert.doesNotMatch(render({}), /TEST101/)
    assert.match(render({}), /Shift\+Enter for a new line/)
    assert.match(render({ pending: true }), /Assistant is thinking/)
    assert.match(render({ question: 'Hello' }), /<span>Send<\/span>/)
    assert.match(render({ pending: true }), /<span>Sending<\/span>/)
    assert.match(render({ error: 'Failed', failed: 'question' }), /Retry reply/)
    const html = render({ messages: [{ id: 1, role: 'student', text: 'first' }, { id: 2, role: 'assistant', text: '<script>unsafe()</script>' }] })
    assert.match(html, /assistant-message-student/)
    assert.match(html, /assistant-message-assistant/)
    assert.match(html, /&lt;script&gt;/)
    assert.doesNotMatch(html, /<script>/)
    assert.doesNotMatch(html, /Try asking/)
    assert.doesNotMatch(html, /What tutoring sessions are available\?|Find a Python tutor|How do I book a session\?/)
    assert.ok(html.indexOf('first') < html.indexOf('&lt;script&gt;'))
    const longReply = '1. CS101 - Python\nTutor: Example Tutor\nStarts: tomorrow at 3 p.m.\n\n2. CS201 - Data structures\nTutor: Another Tutor\nStarts: Friday at 2 p.m.\n\n' + 'Session details remain plain text. '.repeat(30)
    const longHtml = render({ messages: [
      { id: 1, role: 'student', text: 'Find a Python tutor' },
      { id: 2, role: 'assistant', text: longReply },
      { id: 3, role: 'student', text: 'How do I book?' },
      { id: 4, role: 'assistant', text: 'Open Find a Tutor.' },
    ] })
    assert.ok(longHtml.includes(longReply))
    assert.ok(longHtml.indexOf(longReply) < longHtml.indexOf('Open Find a Tutor.'))
    assert.equal((longHtml.match(/class="assistant-message assistant-message-/g) || []).length, 4)
    const { default: Header } = await server.ssrLoadModule('/src/components/Header.jsx')
    const props = { activePage: 'assistant', hrefForPage: (page) => `/${page}`, motion: {}, theme: {} }
    for (const phase of ['checking', 'anonymous']) {
      const nav = renderToStaticMarkup(createElement(Header, { ...props, auth: { phase, user: null } }))
      assert.doesNotMatch(nav, /href="\/assistant"/)
      assert.doesNotMatch(nav, /Booking preview|href="\/sessions"/)
    }
    const nav = renderToStaticMarkup(createElement(Header, { ...props, auth: { phase: 'authenticated', user: { id: 1 } } }))
    assert.doesNotMatch(nav, /href="\/assistant"/)
    const signedIn = renderToStaticMarkup(createElement(Assistant, { auth: { phase: 'authenticated', user: { id: 1 } } }))
    assert.match(signedIn, /aria-label="Open StudyCircle Assistant"/)
    assert.match(signedIn, /aria-label="Close StudyCircle Assistant"/)
    assert.match(signedIn, /role="dialog"/)
    assert.match(signedIn, /hidden=""/)
    const legacy = renderToStaticMarkup(createElement(Assistant, { auth: { phase: 'authenticated', user: { id: 1 } }, legacyRoute: true }))
    assert.match(legacy, /aria-expanded="true"/)
    assert.match(legacy, /aria-modal="true"/)
    assert.match(legacy, /assistant-backdrop/)
    assert.doesNotMatch(legacy, /hidden=""/)
    for (const phase of ['checking', 'anonymous']) {
      assert.equal(renderToStaticMarkup(createElement(Assistant, { auth: { phase, user: null } })), '')
    }
  } finally { await server.close() }
})

test('composer Enter sends once, Shift+Enter and composition retain newlines, blocked or blank input cannot send', () => {
  let sent = 0, prevented = 0
  const event = { key: 'Enter', shiftKey: false, nativeEvent: {}, preventDefault: () => prevented++ }
  const send = () => sent++
  handleAssistantEnter(event, false, 'Question', send)
  assert.equal(sent, 1)
  assert.equal(prevented, 1)
  handleAssistantEnter({ ...event, shiftKey: true }, false, 'Question', send)
  handleAssistantEnter({ ...event, nativeEvent: { isComposing: true } }, false, 'Question', send)
  assert.equal(prevented, 1)
  handleAssistantEnter(event, true, 'Question', send)
  handleAssistantEnter(event, false, '   ', send)
  assert.equal(sent, 1)
})
