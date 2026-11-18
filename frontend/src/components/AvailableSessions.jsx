import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import TutorRating from './TutorRating.jsx'
import SessionSeats from './SessionSeats.jsx'
import { isGroupFull } from '../utils/sessionSeats.js'
import AppLink from './AppLink.jsx'
import { authClient } from '../services/authClient.js'
import { createSessionBrowser } from '../services/sessionBrowser.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import { filterLiveSessions, groupSessionsByTutor } from '../utils/liveTutors.js'
import SubjectHero from './SubjectHero.jsx'
import TutorSearch from './TutorSearch.jsx'
import './TutorResults.css'
import './StudentAccount.css'
import './AvailableSessions.css'

// App remounts on account changes, clearing all results and confirmations.
export default function AvailableSessions({ auth, signInHref, onSignIn, myBookingsHref, onMyBookings, schoolStatusHref, onSchoolStatus, view = 'sessions' }) {
  const grouped = view === 'tutors'
  const userId = auth.user?.id
  const [browser] = useState(() => createSessionBrowser(userId))
  const state = useSyncExternalStore(browser.subscribe, browser.getSnapshot)
  const heading = useRef(null)
  const searchInput = useRef(null)
  const [query, setQuery] = useState('')
  const feedback = useRef(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const busy = state.pendingSession !== null
  const signinRequired = state.loadError?.code === 'signin' || state.bookingError?.code === 'signin'

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!userId) return
    browser.start()
    const refresh = () => { if (document.visibilityState !== 'hidden') void browser.refresh() }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
      browser.stop()
    }
  }, [browser, userId])
  useEffect(() => {
    if (state.lastBooking || state.bookingError || state.loadError) feedback.current?.focus()
  }, [state.lastBooking, state.bookingError, state.loadError])

  function signInAgain() {
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }

  return <section className={grouped ? 'live-tutor-discovery available-sessions' : 'student-account-page available-sessions'} aria-labelledby="page-title">
    {grouped ? <><SubjectHero headingRef={heading} /><TutorSearch value={query} onChange={setQuery} inputRef={searchInput} /><div className="tutor-results-heading live-discovery-heading"><h2>Find a Tutor</h2><p>Book available sessions. Times are shown in <strong>{timeZone}</strong>.</p></div></> : <div className="student-account-intro"><span className="booking-eyebrow">Learn together</span><h1 id="page-title" tabIndex={-1} ref={heading}>Available sessions</h1><p>Browse sessions offered by approved tutors and book your place. Times are shown in <strong>{timeZone}</strong>.</p></div>}
    {!userId ? <div className="student-account-card student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in…' : grouped ? 'Sign in with your verified student account to find tutors and book sessions.' : 'Sign in to browse and book sessions.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
      <div className="live-session-toolbar"><p>Availability and booking eligibility are checked by Django.</p><button className="application-secondary" type="button" disabled={busy || state.phase === 'loading'} onClick={browser.refresh}>Refresh availability</button></div>
      <div tabIndex={-1} ref={feedback} className="live-session-feedback">
        {state.lastBooking && <div className="student-account-notice" role="status"><strong>Booking confirmed</strong><p>Booking ID: {state.lastBooking.id} · Status: {state.lastBooking.status} · Session ID: {state.lastBooking.session}</p><AppLink href={myBookingsHref} onNavigate={onMyBookings}>View My Bookings</AppLink></div>}
        {[state.bookingError, state.loadError].filter(Boolean).map((error, index) => <div className="student-account-error" role="alert" key={index}><p>{index === 0 && error === state.bookingError ? 'Booking: ' : 'Availability: '}{error.message}</p>{Object.entries(error.fields || {}).map(([field, message]) => <p key={field}>{field}: {message}</p>)}</div>)}
        {[state.loadError, state.bookingError].some((error) => error?.code === 'permission') && <p>Current verified university eligibility is required to browse and book.{schoolStatusHref && <> <AppLink href={schoolStatusHref} onNavigate={onSchoolStatus}>Check student school details</AppLink></>}</p>}
        {signinRequired && <AppLink className="booking-text-button" href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}
      </div>
      {state.phase === 'loading' && <p role="status">{state.lastBooking ? 'Refreshing availability from Django…' : 'Loading available sessions…'}</p>}
      {state.phase === 'ready' && state.sessions.length === 0 && <div className="student-account-card"><p role="status">{grouped ? 'No tutors have sessions available to book right now. Refresh availability to check again.' : 'No sessions are available to book right now. Refresh availability to check again.'}</p></div>}
      {state.phase === 'ready' && <div className={grouped ? 'tutor-results-column' : undefined}><SessionAvailability sessions={state.sessions} grouped={grouped} query={query} timeZone={timeZone} busy={busy} signinRequired={signinRequired} confirmed={state.confirmed} pendingSession={state.pendingSession} onBook={browser.book} /></div>}
    </>}
  </section>
}

export function SessionAvailability({ sessions, grouped, query = '', timeZone, busy, signinRequired, confirmed, pendingSession, onBook }) {
  const visibleSessions = grouped ? filterLiveSessions(sessions, query) : sessions
  if (grouped && sessions.length > 0 && visibleSessions.length === 0) return <div className="student-account-card"><p role="status">No tutors match "{query.trim()}". Try a different tutor name, course title, or course code, or clear the search.</p></div>
  function sessionCard(session, nested = false) {
    const Heading = nested ? 'h3' : 'h2'
    const full = isGroupFull(session)
    return <article className={nested ? 'live-session-card live-tutor-session' : 'student-account-card live-session-card'} key={session.id} aria-labelledby={`live-session-${session.id}`}>
      <p className="booking-eyebrow">{session.course_code} - {session.university_name}</p>
      <Heading id={`live-session-${session.id}`}>{session.topic}</Heading>
      <p className="live-session-course">{session.course_title}</p>
      <p className="live-session-tutor">Tutor <strong>{session.tutor_name}</strong></p>
      <dl><div><dt>Session type</dt><dd>{session.session_type === 'group' ? 'Group' : 'One-on-one'}</dd></div>
        <div><dt>Starts ({timeZone})</dt><dd><time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time></dd></div>
        <div><dt>Ends ({timeZone})</dt><dd><time dateTime={session.end_at}>{formatLiveSessionTime(session.end_at, timeZone)}</time></dd></div></dl>
      <SessionSeats session={session} />
      <button className="application-primary" type="button" disabled={busy || signinRequired || full || Boolean(confirmed[session.id])} onClick={() => onBook(session.id)} aria-label={confirmed[session.id] ? `Booked ${session.topic}` : full ? `Full: ${session.topic}` : `Book ${session.topic}`}>
        {pendingSession === session.id ? 'Booking...' : confirmed[session.id] ? `Booked - ID ${confirmed[session.id]}` : full ? 'Full' : 'Book session'}
      </button>
    </article>
  }
  return <div className={grouped ? 'tutor-card-grid' : 'live-session-list'} aria-busy={busy}>{grouped ? groupSessionsByTutor(visibleSessions).map((tutor) => <section key={tutor.id} className="student-account-card live-tutor-card" aria-labelledby={`live-tutor-${tutor.id}`}>
    <h2 id={`live-tutor-${tutor.id}`}>{tutor.name}</h2>
    <TutorRating average={tutor.ratingAverage} count={tutor.ratingCount} />
    <ul className="live-tutor-courses" aria-label="Courses with available sessions">{tutor.courses.map((course) => <li key={course.id}>{course.code} - {course.title} ({course.university})</li>)}</ul>
    {tutor.sessions.map((session) => sessionCard(session, true))}
  </section>) : sessions.map((session) => sessionCard(session))}</div>
}
