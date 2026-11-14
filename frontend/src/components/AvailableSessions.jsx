import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import AppLink from './AppLink.jsx'
import { authClient } from '../services/authClient.js'
import { createSessionBrowser } from '../services/sessionBrowser.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import './StudentAccount.css'
import './AvailableSessions.css'

// App remounts on account changes, clearing all results and confirmations.
export default function AvailableSessions({ auth, signInHref, onSignIn, myBookingsHref, onMyBookings }) {
  const userId = auth.user?.id
  const [browser] = useState(() => createSessionBrowser(userId))
  const state = useSyncExternalStore(browser.subscribe, browser.getSnapshot)
  const heading = useRef(null)
  const feedback = useRef(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const busy = state.pendingSession !== null
  const signinRequired = state.loadError?.code === 'signin' || state.bookingError?.code === 'signin'

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!userId) return
    browser.start()
    return browser.stop
  }, [browser, userId])
  useEffect(() => {
    if (state.lastBooking || state.bookingError || state.loadError) feedback.current?.focus()
  }, [state.lastBooking, state.bookingError, state.loadError])

  function signInAgain() {
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }

  return <section className="student-account-page available-sessions" aria-labelledby="page-title">
    <div className="student-account-intro"><span className="booking-eyebrow">Learn together</span><h1 id="page-title" tabIndex={-1} ref={heading}>Available sessions</h1><p>Browse sessions offered by approved tutors and book your place. Times are shown in <strong>{timeZone}</strong>.</p></div>
    {!userId ? <div className="student-account-card student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in…' : 'Sign in to browse and book sessions.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
      <div className="live-session-toolbar"><p>Availability and booking eligibility are checked by Django.</p><button className="application-secondary" type="button" disabled={busy || state.phase === 'loading'} onClick={browser.refresh}>Refresh availability</button></div>
      <div tabIndex={-1} ref={feedback} className="live-session-feedback">
        {state.lastBooking && <div className="student-account-notice" role="status"><strong>Booking confirmed</strong><p>Booking ID: {state.lastBooking.id} · Status: {state.lastBooking.status} · Session ID: {state.lastBooking.session}</p><AppLink href={myBookingsHref} onNavigate={onMyBookings}>View My Bookings</AppLink></div>}
        {[state.bookingError, state.loadError].filter(Boolean).map((error, index) => <div className="student-account-error" role="alert" key={index}><p>{index === 0 && error === state.bookingError ? 'Booking: ' : 'Availability: '}{error.message}</p>{Object.entries(error.fields || {}).map(([field, message]) => <p key={field}>{field}: {message}</p>)}</div>)}
        {signinRequired && <AppLink className="booking-text-button" href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}
      </div>
      {state.phase === 'loading' && <p role="status">{state.lastBooking ? 'Refreshing availability from Django…' : 'Loading available sessions…'}</p>}
      {state.phase === 'ready' && state.sessions.length === 0 && <div className="student-account-card"><p role="status">No sessions are available to book right now. Refresh availability to check again.</p></div>}
      {state.phase === 'ready' && <div className="live-session-list" aria-busy={busy}>{state.sessions.map((session) => <article className="student-account-card live-session-card" key={session.id} aria-labelledby={`live-session-${session.id}`}>
        <p className="booking-eyebrow">{session.course_code} · {session.university_name}</p>
        <h2 id={`live-session-${session.id}`}>{session.topic}</h2>
        <p>{session.course_title}</p>
        <dl><div><dt>Tutor</dt><dd>{session.tutor_name}</dd></div><div><dt>Session type</dt><dd>{session.session_type === 'group' ? 'Group' : 'One-on-one'}</dd></div>
          <div><dt>Starts ({timeZone})</dt><dd><time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time></dd></div>
          <div><dt>Ends ({timeZone})</dt><dd><time dateTime={session.end_at}>{formatLiveSessionTime(session.end_at, timeZone)}</time></dd></div></dl>
        <button className="application-primary" type="button" disabled={busy || signinRequired || Boolean(state.confirmed[session.id])} onClick={() => browser.book(session.id)} aria-label={state.confirmed[session.id] ? `Booked ${session.topic}` : `Book ${session.topic}`}>
          {state.pendingSession === session.id ? 'Booking…' : state.confirmed[session.id] ? `Booked · ID ${state.confirmed[session.id]}` : 'Book session'}
        </button>
      </article>)}</div>}
    </>}
  </section>
}
