import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import AppLink from './AppLink.jsx'
import StudentBookingActions from './StudentBookingActions.jsx'
import AttendanceConfirmation from './AttendanceConfirmation.jsx'
import BookingRating from './BookingRating.jsx'
import SessionHeading from './SessionHeading.jsx'
import SessionConfirmationDetails from './SessionConfirmationDetails.jsx'
import useMeetingHistoryRefresh from '../hooks/useMeetingHistoryRefresh.js'
import { authClient } from '../services/authClient.js'
import { createBookingHistory } from '../services/bookingHistory.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import './StudentAccount.css'
import './AvailableSessions.css'
import './MyBookings.css'

// App remounts this screen when the signed-in account changes, including the
// transition from initial restoration to the authenticated account.
export default function MyBookings({ auth, signInHref, onSignIn }) {
  const userId = auth.user?.id
  const [history] = useState(() => createBookingHistory(userId))
  const state = useSyncExternalStore(history.subscribe, history.getSnapshot)
  useMeetingHistoryRefresh(state.bookings, history.refresh)
  const heading = useRef(null)
  const feedback = useRef(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const busy = state.pendingCancellation !== null || state.pendingAttendance !== null || state.pendingRating !== null

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!userId) return
    history.start()
    return history.stop
  }, [history, userId])
  useEffect(() => { if (state.error) feedback.current?.focus() }, [state.error])

  function signInAgain() {
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }

  return <section className="student-account-page my-bookings-page" aria-labelledby="page-title">
    <div className="student-account-intro"><span className="booking-eyebrow">Your learning</span><h1 id="page-title" tabIndex={-1} ref={heading}>My Bookings</h1><p>Your saved bookings, including past and cancelled sessions. Times are shown in <strong>{timeZone}</strong>.</p></div>
    {!userId ? <div className="student-account-card student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in…' : 'Sign in to see your bookings.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
      <div className="live-session-toolbar"><p>Meeting links appear when access is available for your booking.</p><button className="application-secondary" type="button" disabled={state.phase === 'loading' || busy} onClick={history.refresh}>Refresh bookings</button></div>
      {state.lastRating && <p className="student-account-notice" role="status">Your {state.lastRating.rating}/5 star rating was saved.</p>}
      {state.lastAttendance && <p className="student-account-notice" role="status">Your attendance confirmation was saved.</p>}
      {state.lastCancellation && <div className="student-account-notice" role="status"><p>Your booking was cancelled. It remains in your history without meeting access.</p><SessionConfirmationDetails session={state.bookings.find((booking) => booking.id === state.lastCancellation.id) || {}} timeZone={timeZone} /></div>}
      {state.error && <div className="student-account-error" tabIndex={-1} ref={feedback} role="alert"><p>{state.error.message}</p>{Object.entries(state.error.fields || {}).map(([field, message]) => <p key={field}>{message}</p>)}{state.error.code === 'signin' && <AppLink href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}</div>}
      {state.phase === 'loading' && <p role="status">Loading your bookings…</p>}
      {state.phase === 'ready' && state.bookings.length === 0 && <div className="student-account-card"><p role="status">You have no bookings yet.</p></div>}
      {state.phase === 'ready' && <div className="live-session-list">{state.bookings.map((booking) => <article className="student-account-card live-session-card" key={booking.id} data-status={booking.session_status} aria-labelledby={`booking-${booking.id}`}>
        <p className="booking-eyebrow">{booking.course_code}</p>
        <SessionHeading session={booking} id={`booking-${booking.id}`} />
        <p className="live-session-tutor">Tutor <strong>{booking.tutor_name}</strong></p>
        <dl><div><dt>Booking status</dt><dd><span className="live-session-status" data-status={booking.status}>{booking.status}</span></dd></div><div><dt>Session status</dt><dd><span className="live-session-status" data-status={booking.session_status}>{booking.session_status}</span></dd></div>
          <div><dt>Session type</dt><dd>{booking.session_type === 'group' ? 'Group' : 'One-on-one'}</dd></div>
          </dl>
        <dl className="my-bookings-time">
          <div><dt>Starts</dt><dd><time dateTime={booking.start_at}>{formatLiveSessionTime(booking.start_at, timeZone)}</time></dd></div>
          <div><dt>Ends</dt><dd><time dateTime={booking.end_at}>{formatLiveSessionTime(booking.end_at, timeZone)}</time></dd></div>
          </dl>
        <StudentBookingActions booking={booking} timeZone={timeZone} disabled={busy || state.error?.code === 'signin'} pending={state.pendingCancellation === booking.id} onCancel={() => history.cancel(booking.id)} />
        <AttendanceConfirmation booking={booking} side="student" sessionStatus={booking.session_status} timeZone={timeZone} disabled={busy || state.error?.code === 'signin'} pending={state.pendingAttendance === booking.id} onConfirm={() => history.confirmAttendance(booking.id)} />
        <BookingRating booking={booking} disabled={busy || state.error?.code === 'signin'} pending={state.pendingRating === booking.id} onRate={(rating) => history.rate(booking.id, rating)} />
      </article>)}</div>}
    </>}
  </section>
}
