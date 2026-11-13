import { useState } from 'react'
import { getBookingStatus } from '../utils/bookingPreview.js'
import SessionDetails from './SessionDetails.jsx'
import BookingLearningFocus from './BookingLearningFocus.jsx'
import AppLink from './AppLink.jsx'
import './Booking.css'

const labels = { pending: 'Pending', confirmed: 'Confirmed', declined: 'Declined', cancelled: 'Cancelled', expired: 'Expired', completed: 'Completed' }
const views = [{ id: 'upcoming', label: 'Upcoming' }, { id: 'pending', label: 'Pending' }, { id: 'history', label: 'History' }]
const viewFor = (status) => status === 'confirmed' ? 'upcoming' : status === 'pending' ? 'pending' : 'history'

function SessionCard({ booking, tutor, course, timeZone, timeZoneLabel, onOpenTutor, onWithdraw, onWithdrawFocus, getTutorHref }) {
  const [withdrawing, setWithdrawing] = useState(false)
  return (
    <article className="my-session-card" aria-label={`${course.name} with ${tutor.name}, ${labels[booking.displayStatus]}`}>
      <div className="my-session-card-heading"><span className={`booking-status is-${booking.displayStatus}`}>{labels[booking.displayStatus]}</span><span className="booking-record-label">{booking.example ? 'Example session' : 'Demo request'}</span></div>
      <h2>{course.name}</h2>
      <AppLink className="my-session-tutor" href={getTutorHref(tutor.id)} data-focus-key={`session-${booking.id}-tutor`} onNavigate={() => onOpenTutor(tutor)}><span className="my-session-avatar" aria-hidden="true">{tutor.initials}</span><span>With {tutor.name}</span><span aria-hidden="true">↗</span></AppLink>
      <SessionDetails session={booking.session} timeZone={timeZone} timeZoneLabel={timeZoneLabel} />
      <BookingLearningFocus learningFocus={booking.learningFocus} />
      {booking.note && <details className="my-session-note"><summary>Extra learning details</summary><p>{booking.note}</p></details>}
      <div className="my-session-next-step">
        {booking.displayStatus === 'pending' ? <p><strong>Waiting for tutor acceptance.</strong> You’ll find the response here once real bookings are connected. This demo request expires if it is still pending when the session starts.</p>
          : booking.displayStatus === 'confirmed' ? <><p><strong>Your place is confirmed in this example.</strong> Your lesson will take place inside StudyCircle. Video is not available in this preview yet.</p><button className="booking-primary" type="button" disabled>Enter classroom</button></>
          : booking.displayStatus === 'declined' ? <p>The tutor couldn’t accept this example request. You can look for another time.</p>
          : booking.displayStatus === 'expired' ? <p>This request wasn’t accepted before the session started. Choose another time to try again.</p>
          : booking.displayStatus === 'cancelled' ? <p>{booking.example ? 'This example session was cancelled.' : 'You withdrew this request. No session was confirmed.'}</p>
          : <p>This example session has ended.</p>}
      </div>
      {booking.displayStatus === 'pending' && !booking.example ? (
        withdrawing ? <div className="booking-withdraw-confirmation"><p>Withdraw this request?</p><div><button className="booking-secondary" type="button" onClick={() => setWithdrawing(false)}>Keep request</button><button className="booking-danger" type="button" onClick={() => { onWithdraw(booking.id); onWithdrawFocus() }}>Yes, withdraw</button></div></div>
          : <button className="booking-text-button" type="button" onClick={() => setWithdrawing(true)}>Withdraw request</button>
      ) : booking.displayStatus !== 'confirmed' && <button className="booking-text-button" type="button" onClick={() => onOpenTutor(tutor, 'sessions')}>Find another session <span aria-hidden="true">→</span></button>}
    </article>
  )
}

export default function MySessions({ requests, examples, showExamples, onToggleExamples, view, onViewChange, tutorsById, coursesById, timeZone, timeZoneLabel, now, headingRef, storageAvailable, onOpenTutor, onWithdraw, onFindTutor, getTutorHref }) {
  const [announcement, setAnnouncement] = useState('')
  const bookings = [...requests, ...(showExamples ? examples : [])]
    .filter((booking) => tutorsById[booking.tutorId] && coursesById[booking.courseId])
    .map((booking) => ({ ...booking, displayStatus: getBookingStatus(booking, now) }))
  const counts = Object.fromEntries(views.map((item) => [item.id, bookings.filter((booking) => viewFor(booking.displayStatus) === item.id).length]))
  const displayed = bookings.filter((booking) => viewFor(booking.displayStatus) === view)
    .sort((a, b) => (new Date(a.session.startsAt) - new Date(b.session.startsAt)) * (view === 'history' ? -1 : 1))

  function withdrawRequest(id) {
    const withdrawn = onWithdraw(id)
    setAnnouncement(withdrawn ? 'Request withdrawn. You can find it in History.' : 'This request has already expired. You can find it in History.')
  }

  return (
    <section className="my-sessions-page" aria-labelledby="my-sessions-title">
      <div className="my-sessions-introduction"><div><p className="booking-eyebrow">Your learning, together</p><h1 id="my-sessions-title" tabIndex={-1} ref={headingRef}>My sessions</h1><p>Keep track of requests, confirmed sessions, and past learning.</p></div><button className="booking-secondary" type="button" onClick={onFindTutor}>Find a tutor <span aria-hidden="true">→</span></button></div>
      <div className="my-sessions-preview"><div><strong>Booking preview</strong><p>Your demo requests stay on this browser. No tutor is contacted. Examples show how tutor responses will look.</p></div><button className="booking-secondary" type="button" aria-pressed={showExamples} onClick={onToggleExamples}>{showExamples ? 'Hide example sessions' : 'Show example sessions'}</button></div>
      {!storageAvailable && <p className="booking-storage-notice" role="status">Browser storage is unavailable. Your demo requests will last until this page is refreshed.</p>}
      <p className="my-session-announcement" role="status">{announcement}</p>
      <div className="my-sessions-view-switch" role="group" aria-label="Session views">{views.map((item) => <button type="button" key={item.id} aria-pressed={view === item.id} onClick={() => { onViewChange(item.id); setAnnouncement('') }}>{item.label}<span>{counts[item.id]}</span></button>)}</div>
      <div className="my-sessions-list-heading"><h2>{views.find((item) => item.id === view).label === 'Pending' ? 'Awaiting tutor acceptance' : view === 'upcoming' ? 'Your upcoming sessions' : 'Your session history'}</h2><p>{timeZoneLabel} · {timeZone}</p></div>
      {displayed.length > 0 ? <div className="my-sessions-grid">{displayed.map((booking) => <SessionCard key={booking.id} booking={booking} tutor={tutorsById[booking.tutorId]} course={coursesById[booking.courseId]} timeZone={timeZone} timeZoneLabel={timeZoneLabel} onOpenTutor={onOpenTutor} onWithdraw={withdrawRequest} getTutorHref={getTutorHref} onWithdrawFocus={() => requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }))} />)}</div>
        : <div className="my-sessions-empty"><span className="my-sessions-empty-icon" aria-hidden="true">↗</span><h3>{view === 'pending' ? 'No requests waiting for a reply.' : view === 'upcoming' ? 'Your next learning moment starts here.' : 'Your past sessions will appear here.'}</h3><p>{view === 'pending' ? 'Choose a tutor and request a time. It will stay pending until they accept.' : view === 'upcoming' ? 'Once a tutor accepts your request, your confirmed session will appear here.' : 'Completed, declined, cancelled, and expired requests stay together in History.'}</p><button className="booking-primary" type="button" onClick={onFindTutor}>Find a tutor</button></div>}
    </section>
  )
}