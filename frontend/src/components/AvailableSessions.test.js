import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('Find a Tutor renders one card per session, including two from one tutor, with course before topic', async () => {
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { SessionAvailability } = await server.ssrLoadModule('/src/components/AvailableSessions.jsx')
    const first = { id: 21, tutor: 8, tutor_name: 'Live tutor', course: 12, course_code: 'TEST101', course_title: 'Test course', university: 1,
      university_name: 'Test university', topic: 'Exam practice', start_at: '2027-01-01T15:00:00Z', end_at: '2027-01-01T16:00:00Z', session_type: 'group', meeting_url: 'private-meeting', rating: 5 }
    const props = { sessions: [first, { ...first, id: 22, topic: 'More practice' }], grouped: true, timeZone: 'America/New_York', busy: false, signinRequired: false, confirmed: {}, pendingSession: null, onBook: () => {} }
    const html = renderToStaticMarkup(createElement(SessionAvailability, props))
    assert.equal((html.match(/<article /g) || []).length, 2)
    for (const card of html.match(/<article[\s\S]*?<\/article>/g)) {
      assert.match(card, /<h2[^>]*>Test course<\/h2>[\s\S]*class="live-session-topic"/)
      assert.match(card, /Live tutor/)
      assert.match(card, />Book session</)
    }
    assert.match(html, /Live tutor/)
    assert.equal((html.match(/class="live-session-tutor"/g) || []).length, 2)
    assert.match(html, /TEST101/)
    assert.match(html, /10:00/)
    assert.match(html, /11:00/)
    assert.doesNotMatch(html, /Starts|Ends|America\/New_York/)
    assert.match(html, /class="discovery-session-time"/)
    assert.match(html, /class="discovery-tutor-summary"/)
    assert.equal((html.match(/>Book session</g) || []).length, 2)
    assert.doesNotMatch(html, /private-meeting|language|18 tutors|href=/i)
    assert.match(html, /Ratings unavailable/)
    const rated = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [
      { ...first, tutor_rating_average: 4.5, tutor_rating_count: 2 },
      { ...first, id: 22, tutor_rating_average: 4.5, tutor_rating_count: 2 },
    ] }))
    assert.equal((rated.match(/aria-label="4.5 out of 5 stars, 2 ratings"/g) || []).length, 2)
    assert.match(rated, /class="rating-star" aria-hidden="true">★/)
    assert.match(rated, /2 ratings/)
    const unrated = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [
      { ...first, tutor_rating_average: null, tutor_rating_count: 0 },
    ] }))
    assert.match(unrated, /No ratings yet\./)
    const booked = renderToStaticMarkup(createElement(SessionAvailability, { ...props, confirmed: { 21: 31 } }))
    assert.match(booked, /disabled="" aria-label="Booked Exam practice"/)
    assert.match(booked, />Booked<\/button>/)
    const empty = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [] }))
    assert.doesNotMatch(empty, /Live tutor|Book session|TEST101/)
    assert.match(empty, /No tutoring sessions available right now/)
    assert.match(empty, /Check back later for new sessions\./)
    assert.equal((empty.match(/<button/g) || []).length, 1)
    assert.match(empty, />Refresh availability<\/button>/)
    let refreshed = 0
    SessionAvailability({ ...props, sessions: [], onRefresh: () => refreshed++ }).props.children[1].props.onClick()
    assert.equal(refreshed, 1)
    const partial = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [{ ...first, capacity: 4, confirmed_seats: 2 }] }))
    assert.match(partial, /2 of 4 seats booked/)
    assert.match(partial, />Book session</)
    const full = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [{ ...first, capacity: 4, confirmed_seats: 4 }] }))
    assert.match(full, /4 of 4 seats booked/)
    assert.match(full, /disabled="" aria-label="Full: Exam practice"/)
    assert.match(full, />Full</)
    assert.doesNotMatch(full, />Book session</)
    assert.match(full, /data-status="scheduled" data-full="true"/)
    assert.match(full, /data-status="full">Full/)
    const longTopic = 'Practice with motion, energy, momentum, and detailed examples for the next exam'
    const varied = renderToStaticMarkup(createElement(SessionAvailability, { ...props, sessions: [
      { ...first, session_type: 'one_on_one', topic: 'Motion' },
      { ...first, id: 22, session_type: 'group', topic: longTopic, capacity: 4, confirmed_seats: 2 },
    ] }))
    assert.equal((varied.match(/<article class="student-account-card live-session-card"/g) || []).length, 2)
    assert.ok(varied.includes(longTopic), 'long topics remain complete')
    assert.match(varied, /One-on-one/)
    assert.match(varied, /Group/)
    assert.equal((varied.match(/class="discovery-session-format"/g) || []).length, 2)
    assert.match(varied, /Group<\/span><span aria-hidden="true">·<\/span><p class="session-seat-count"/)
    assert.equal((varied.match(/>Book session</g) || []).length, 2)
    const searchProps = { ...props, sessions: [first, { ...first, id: 22, course: 13, course_code: 'MATH202', course_title: 'Calculus', topic: 'Derivatives' }] }
    const courseMatch = renderToStaticMarkup(createElement(SessionAvailability, { ...searchProps, query: ' test101 ' }))
    assert.match(courseMatch, /TEST101/)
    assert.doesNotMatch(courseMatch, /MATH202|Calculus|Derivatives/)
    const nameMatch = renderToStaticMarkup(createElement(SessionAvailability, { ...searchProps, query: 'LIVE TUT' }))
    assert.match(nameMatch, /TEST101/)
    assert.match(nameMatch, /MATH202/)
    const noMatch = renderToStaticMarkup(createElement(SessionAvailability, { ...searchProps, query: 'unknown-course' }))
    assert.match(noMatch, /role="status">No sessions match your search/)
    assert.match(noMatch, />Clear search<\/button>/)
    assert.doesNotMatch(noMatch, /Refresh availability|Check back later/)
    let cleared = 0
    SessionAvailability({ ...searchProps, query: 'unknown-course', onClearSearch: () => cleared++ }).props.children[1].props.onClick()
    assert.equal(cleared, 1)
    assert.doesNotMatch(noMatch, /Book session|Live tutor/)
    // Searching Find a Tutor cannot constrain the separate Available sessions view.
    const ungrouped = renderToStaticMarkup(createElement(SessionAvailability, { ...searchProps, grouped: false, query: 'unknown-course' }))
    assert.match(ungrouped, /TEST101/)
    assert.match(ungrouped, /MATH202/)
    assert.match(ungrouped, /Starts \(America\/New_York\)/)
    assert.doesNotMatch(ungrouped, /discovery-session-time|discovery-session-format/)
    const { default: TutorSearch } = await server.ssrLoadModule('/src/components/TutorSearch.jsx')
    const searchHtml = renderToStaticMarkup(createElement(TutorSearch, { value: 'TEST101', onChange: () => {}, inputRef: { current: null } }))
    assert.match(searchHtml, /class="tutor-search-container"/)
    assert.match(searchHtml, /class="tutor-search" role="search"/)
    assert.match(searchHtml, /type="search"/)
    assert.match(searchHtml, /Clear search text/)
    assert.doesNotMatch(searchHtml, /combobox|listbox|Sample profiles|rating|language/)
  } finally {
    await server.close()
  }
})
