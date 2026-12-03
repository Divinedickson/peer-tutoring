import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import TutorRating from './TutorRating.jsx'
import SessionSeats from './SessionSeats.jsx'
import SessionHeading from './SessionHeading.jsx'
import SessionConfirmationDetails from './SessionConfirmationDetails.jsx'
import { isGroupFull } from '../utils/sessionSeats.js'
import AppLink from './AppLink.jsx'
import { authClient } from '../services/authClient.js'
import { createSessionBrowser } from '../services/sessionBrowser.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import { formatDiscoverySessionRange } from '../utils/discoverySessionTime.js'
import { filterLiveSessions } from '../utils/liveTutors.js'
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
  const hasVisibleSessions = state.phase === 'ready' && (grouped ? filterLiveSessions(state.sessions, query) : state.sessions).length > 0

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
      {hasVisibleSessions && <div className="live-session-toolbar"><p>Choose a session to book your place. Availability can change.</p><button className="application-secondary" type="button" disabled={busy} onClick={browser.refresh}>Refresh availability</button></div>}
      <div tabIndex={-1} ref={feedback} className="live-session-feedback">
        {state.lastBooking && <div className="student-account-notice" role="status"><strong>Booking confirmed</strong><SessionConfirmationDetails session={state.lastBooking} timeZone={timeZone} /><p>Your place is saved. Open My Bookings for session details and meeting access.</p><AppLink href={myBookingsHref} onNavigate={onMyBookings}>View My Bookings</AppLink></div>}
        {[state.bookingError, state.loadError].filter(Boolean).map((error, index) => <div className="student-account-error" role="alert" key={index}><p>{index === 0 && error === state.bookingError ? 'Booking: ' : 'Availability: '}{error.message}</p>{Object.entries(error.fields || {}).map(([field, message]) => <p key={field}>{message}</p>)}</div>)}
        {[state.loadError, state.bookingError].some((error) => error?.code === 'permission') && <p>Verify your school email and check your student school details to browse and book.{schoolStatusHref && <> <AppLink href={schoolStatusHref} onNavigate={onSchoolStatus}>Check student school details</AppLink></>}</p>}
        {signinRequired && <AppLink className="booking-text-button" href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}
        {state.loadError && !signinRequired && <button className="application-secondary" type="button" disabled={busy} onClick={browser.refresh}>Try again</button>}
      </div>
      {state.phase === 'loading' && <p role="status">{state.lastBooking ? 'Refreshing availability…' : 'Loading available sessions…'}</p>}
      {state.phase === 'ready' && <div className={grouped ? 'tutor-results-column' : undefined}><SessionAvailability sessions={state.sessions} grouped={grouped} query={query} timeZone={timeZone} busy={busy} signinRequired={signinRequired} confirmed={state.confirmed} pendingSession={state.pendingSession} onBook={browser.book} onRefresh={browser.refresh} onClearSearch={() => { setQuery(''); searchInput.current?.focus() }} /></div>}
    </>}
  </section>
}

export function SessionAvailability({ sessions, grouped, query = '', timeZone, busy, signinRequired, confirmed, pendingSession, onBook, onRefresh, onClearSearch }) {
  const visibleSessions = grouped ? filterLiveSessions(sessions, query) : sessions
  if (sessions.length === 0) return <div className="student-account-card live-session-empty">
    <div role="status"><h2>No tutoring sessions available right now</h2><p>Check back later for new sessions.</p></div>
    <button className="application-secondary" type="button" disabled={busy || signinRequired} onClick={onRefresh}>Refresh availability</button>
  </div>
  if (visibleSessions.length === 0) return <div className="student-account-card live-session-empty">
    <h2 role="status">No sessions match your search</h2>
    <button className="application-secondary" type="button" onClick={onClearSearch}>Clear search</button>
  </div>
  function sessionCard(session) {
    const full = isGroupFull(session)
    return <article className="student-account-card live-session-card" key={session.id} data-status="scheduled" data-full={full || undefined} aria-labelledby={`live-session-${session.id}`}>
      <p className="booking-eyebrow">{session.course_code}{session.university_name ? ` - ${session.university_name}` : ''}</p>
      <SessionHeading session={session} id={`live-session-${session.id}`} />
      {grouped ? <>
        <div className="discovery-tutor-summary">
          <p className="live-session-tutor">Tutor <strong>{session.tutor_name}</strong></p>
          <TutorRating average={session.tutor_rating_average} count={session.tutor_rating_count} />
        </div>
        <p className="discovery-session-time">{formatDiscoverySessionRange(session.start_at, session.end_at, timeZone)}</p>
        <div className="discovery-session-format">
          <span>{session.session_type === 'group' ? 'Group' : 'One-on-one'}</span>
          {session.session_type === 'group' && <><span aria-hidden="true">·</span><SessionSeats session={session} /></>}
        </div>
      </> : <>
        <p className="live-session-tutor">Tutor <strong>{session.tutor_name}</strong></p>
        <dl><div><dt>Session type</dt><dd>{session.session_type === 'group' ? 'Group' : 'One-on-one'}</dd></div>
        <div><dt>Starts ({timeZone})</dt><dd><time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time></dd></div>
        <div><dt>Ends ({timeZone})</dt><dd><time dateTime={session.end_at}>{formatLiveSessionTime(session.end_at, timeZone)}</time></dd></div></dl>
        <SessionSeats session={session} />
      </>}
      <button className="application-primary session-book-action" type="button" disabled={busy || signinRequired || full || Boolean(confirmed[session.id])} onClick={() => onBook(session.id)} aria-label={confirmed[session.id] ? `Booked ${session.topic}` : full ? `Full: ${session.topic}` : `Book ${session.topic}`}>
        {pendingSession === session.id ? 'Booking...' : confirmed[session.id] ? 'Booked' : full ? 'Full' : 'Book session'}
      </button>
    </article>
  }
  return <div className={grouped ? 'tutor-card-grid' : 'live-session-list'} aria-busy={busy}>{visibleSessions.map(sessionCard)}</div>
}
