import { useId, useState } from 'react'
import subjectArtwork from '../assets/subjects.webp'
import './TutorCard.css'

function TutorCard({ tutor, course }) {
  const [sessionsOpen, setSessionsOpen] = useState(false)
  const sessionsId = useId()
  const nextSession = tutor.sessions[0]
  const artIndex = course.artIndex

  return (
    <article className="tutor-card" aria-label={`${tutor.name}, ${course.name} tutor`}>
      <div
        className="tutor-cover"
        aria-hidden="true"
        style={{
          backgroundImage: `url("${subjectArtwork}")`,
          backgroundPosition: `${(artIndex % 3) * 50}% ${artIndex < 3 ? 20 : 80}%`,
        }}
      >
        <span className="tutor-cover-label">
          {tutor.supportsCollegeLessons ? 'College & study support' : 'Practical skills support'}
        </span>
      </div>

      <div className="tutor-card-content">
        <div className="tutor-identity">
          <span className="tutor-avatar" aria-hidden="true">{tutor.initials}</span>
          <div className="tutor-identity-text">
            <h3>{tutor.name}</h3>
            <p>{tutor.role}</p>
          </div>
        </div>

        {tutor.approved && (
          <span className="tutor-approval">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m10 2 2.2 1.2 2.5.3.3 2.5L16 8.2l-1.2 2.2-.3 2.5-2.5.3-2.2 1.2-2.2-1.2-2.5-.3-.3-2.5L3.6 8.2l1.2-2.2.3-2.5 2.5-.3L10 2Z" />
              <path d="m7.2 8.2 1.8 1.8 3.3-3.3" />
            </svg>
            Subject approved
          </span>
        )}

        <p className="tutor-course">{course.name}</p>
        <p className="tutor-bio">{tutor.bio}</p>

        <div className="tutor-rating">
          {tutor.reviewCount > 0 && tutor.rating !== null ? (
            <>
              <svg className="rating-star" viewBox="0 0 20 20" aria-hidden="true">
                <path d="m10 2 2.4 4.8 5.3.8-3.9 3.7.9 5.3-4.7-2.5-4.7 2.5.9-5.3-3.9-3.7 5.3-.8L10 2Z" />
              </svg>
              <span>{tutor.rating.toFixed(1)}<span className="visually-hidden"> out of 5 stars</span></span>
              <span className="review-count">({tutor.reviewCount} reviews)</span>
            </>
          ) : <span className="review-count">No reviews yet</span>}
        </div>

        <div className="tutor-next-session">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d="M10 6v4l2.5 1.5" />
          </svg>
          {nextSession ? (
            <span>{nextSession.day}, {nextSession.time} · {nextSession.format === 'Group' ? `${nextSession.availableSeats} seats left` : 'One-on-one'}</span>
          ) : <span>No upcoming sessions</span>}
        </div>

        <div className="tutor-card-actions">
          <span className="free-tutoring">Free tutoring</span>
          <button
            className="view-sessions-button"
            type="button"
            aria-expanded={sessionsOpen}
            aria-controls={sessionsId}
            onClick={() => setSessionsOpen((open) => !open)}
          >
            {sessionsOpen ? 'Hide sessions' : 'View sessions'}
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={sessionsOpen ? 'm6 12 4-4 4 4' : 'm6 8 4 4 4-4'} />
            </svg>
          </button>
        </div>

        <section className="tutor-session-preview" id={sessionsId} hidden={!sessionsOpen} aria-label={`Sessions with ${tutor.name}`}>
          <h4>Available sessions</h4>
          <p className="session-preview-note">Sample availability · Eastern Time</p>
          {tutor.sessions.length > 0 ? (
            <ul className="session-preview-list">
              {tutor.sessions.map((session) => (
                <li key={session.id}>
                  <strong>{session.day} · {session.time}</strong>
                  <span>{session.duration} minutes · {session.format} · {session.availableSeats} {session.availableSeats === 1 ? 'seat' : 'seats'} available</span>
                </li>
              ))}
            </ul>
          ) : <p className="session-preview-note">Check back for the tutor’s next available times.</p>}
        </section>
      </div>
    </article>
  )
}

export default TutorCard
