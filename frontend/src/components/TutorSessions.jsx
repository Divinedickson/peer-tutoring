import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import AppLink from './AppLink.jsx'
import CancellationConfirmation from './CancellationConfirmation.jsx'
import JoinClickStatus from './JoinClickStatus.jsx'
import AttendanceConfirmation from './AttendanceConfirmation.jsx'
import TutorMeetingLink from './TutorMeetingLink.jsx'
import SessionSeats from './SessionSeats.jsx'
import SessionHeading from './SessionHeading.jsx'
import SessionHistoryHeader from './SessionHistoryHeader.jsx'
import SessionConfirmationDetails from './SessionConfirmationDetails.jsx'
import useMeetingHistoryRefresh from '../hooks/useMeetingHistoryRefresh.js'
import { authClient } from '../services/authClient.js'
import { canCancelSession, createTutorSessionHistory } from '../services/tutorSessionHistory.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import './StudentAccount.css'
import './AvailableSessions.css'
import './TutorSessions.css'

const statusLabels = { scheduled: 'Scheduled', expired: 'Expired', cancelled: 'Cancelled' }

// App keys this view by account ID, including after refresh restores sign-in.
export default function TutorSessions({ auth, signInHref, onSignIn, upcomingOnly = false, mySessionsHref, onMySessions }) {
  const userId = auth.user?.id
  const [history] = useState(() => createTutorSessionHistory(userId))
  const state = useSyncExternalStore(history.subscribe, history.getSnapshot)
  useMeetingHistoryRefresh(state.sessions, history.refresh)
  const heading = useRef(null)
  const feedback = useRef(null)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer) }, [])
  const sessions = upcomingOnly ? state.sessions.filter((session) => session.status === 'scheduled' && Date.parse(session.end_at) > now).sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at)) : state.sessions
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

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

  return <section className={upcomingOnly ? 'student-account-page session-history-page' : 'student-account-page tutor-history-page session-history-page'} aria-labelledby="page-title">
    <SessionHistoryHeader title={upcomingOnly ? 'Upcoming sessions' : 'My Sessions'} timeZone={timeZone} headingRef={heading} showRefresh={Boolean(userId)} refreshLabel="Refresh sessions" refreshDisabled={state.phase === 'loading' || state.pendingJoin !== null || state.pendingCancellation !== null || state.pendingAttendance !== null} onRefresh={history.refresh} />
    {!userId ? <div className="student-account-card student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in…' : 'Sign in to see your tutoring sessions.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
      {state.lastAttendance && <p className="student-account-notice" role="status">Your attendance confirmation was saved.</p>}
      {state.lastCancellation && <div className="student-account-notice" role="status"><p>Your session and all its confirmed bookings were cancelled. They remain in history.</p><SessionConfirmationDetails session={state.sessions.find((session) => session.id === state.lastCancellation.id) || {}} timeZone={timeZone} /></div>}
      {state.error && <div className="student-account-error" tabIndex={-1} ref={feedback} role="alert"><p>{state.error.message}</p>{Object.entries(state.error.fields || {}).map(([field, message]) => <p key={field}>{message}</p>)}{state.error.code === 'signin' && <AppLink href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}</div>}
      {state.phase === 'loading' && <p role="status">Loading your tutoring sessions…</p>}
      {state.phase === 'ready' && sessions.length === 0 && <div className="student-account-card"><p role="status">{upcomingOnly ? 'You have no upcoming tutoring sessions.' : 'You have no tutoring sessions yet.'}</p></div>}
      {state.phase === 'ready' && <div className="live-session-list tutor-session-list">{sessions.map((session) => <article className="student-account-card live-session-card" key={session.id} data-status={session.status} aria-labelledby={`tutor-session-${session.id}`}>
        <p className="booking-eyebrow">{session.course_code}</p>
        <SessionHeading session={session} id={`tutor-session-${session.id}`} />
        <dl><div><dt>Status</dt><dd><span className="live-session-status" data-status={session.status}>{statusLabels[session.status]}</span></dd></div><div><dt>Session type</dt><dd>{session.session_type === 'group' ? 'Group' : 'One-on-one'}</dd></div>
          <div><dt>Starts ({timeZone})</dt><dd><time dateTime={session.start_at}>{formatLiveSessionTime(session.start_at, timeZone)}</time></dd></div>
          <div><dt>Ends ({timeZone})</dt><dd><time dateTime={session.end_at}>{formatLiveSessionTime(session.end_at, timeZone)}</time></dd></div></dl>
        <SessionSeats session={session} />
        <div className="tutor-session-actions">
          <TutorMeetingLink session={session} timeZone={timeZone} onJoin={() => history.join(session.id)} disabled={state.pendingJoin !== null || state.pendingCancellation !== null || state.pendingAttendance !== null || state.error?.code === 'signin'} pending={state.pendingJoin === session.id} />
          {upcomingOnly && <AppLink className="application-secondary" href={mySessionsHref} onNavigate={onMySessions}>My Sessions</AppLink>}
        </div>
        {!upcomingOnly && (session.bookings?.length === 0 ? <p className="tutor-history-empty">No student bookings for this session</p> : <section className="tutor-history-bookings" aria-label="Student attendance"><h3>Student bookings</h3>
          {session.bookings === undefined ? <p>Refresh sessions to load attendance details.</p> : session.bookings.map((booking) => <div key={booking.id} className="live-tutor-session">
            <h4>{booking.student_name}</h4><p>Booking status: <span className="live-session-status" data-status={booking.status}>{booking.status}</span></p>
            <JoinClickStatus booking={booking} />
            <AttendanceConfirmation booking={booking} side="tutor" sessionStatus={session.status} timeZone={timeZone} disabled={state.pendingJoin !== null || state.pendingCancellation !== null || state.pendingAttendance !== null || state.error?.code === 'signin'} pending={state.pendingAttendance === booking.id} onConfirm={() => history.confirmAttendance(booking.id)} />
          </div>)}
        </section>)}
        {canCancelSession(session) && <CancellationConfirmation kind="session" disabled={(state.pendingJoin !== null || state.pendingCancellation !== null || state.pendingAttendance !== null) || state.error?.code === 'signin'} pending={state.pendingCancellation === session.id} onConfirm={(reason) => history.cancel(session.id, reason)} />}
      </article>)}</div>}
    </>}
  </section>
}
