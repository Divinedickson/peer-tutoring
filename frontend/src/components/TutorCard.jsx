import { useId, useState } from 'react'
import subjectArtwork from '../assets/subjects.webp'
import { filterOptions, languages, universities } from '../data/filterOptions.js'
import { hasSubjectApproval } from '../utils/tutorTrust.js'
import { TutorApproval, TutorRating } from './TutorTrust.jsx'
import AppLink from './AppLink.jsx'
import './TutorCard.css'

const universityNames = Object.fromEntries(universities.map((school) => [school.id, school.name]))
const languageNames = Object.fromEntries(languages.map((language) => [language.value, language.label]))
const levelNames = Object.fromEntries(filterOptions.level.map((level) => [level.value, level.label]))

function TutorCard({ tutor, course, onOpenTutor, getTutorHref }) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const bioId = useId()
  const detailsId = useId()
  const canRequest = hasSubjectApproval(tutor, course.id)
  const nextSession = canRequest ? tutor.sessions[0] : undefined
  const artIndex = course.artIndex
  const affiliation = tutor.universityId ? universityNames[tutor.universityId] || 'School not listed' : 'Independent tutor'
  const supportLevels = tutor.levels.map((level) => levelNames[level]).join(' · ')
  const teachingLanguages = tutor.languages.map((language) => languageNames[language]).join(' · ')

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
          <AppLink className="tutor-avatar tutor-profile-avatar" href={getTutorHref(tutor.id)} data-focus-key={`tutor-${tutor.id}-avatar`} aria-label={`View profile for ${tutor.name}`} aria-haspopup="dialog" onNavigate={() => onOpenTutor(tutor, 'profile')}>{tutor.initials}</AppLink>
          <div className="tutor-identity-text">
            <div className="tutor-name-row">
              <h3><AppLink className="tutor-name-link" href={getTutorHref(tutor.id)} data-focus-key={`tutor-${tutor.id}-profile`} aria-haspopup="dialog" onNavigate={() => onOpenTutor(tutor, 'profile')}>{tutor.name}</AppLink></h3>
              {canRequest && <TutorApproval tutorName={tutor.name} courseName={course.name} />}
            </div>
            <p>{tutor.role}</p>
          </div>
        </div>

        <p className="tutor-university">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m2.5 6 7.5-3.5L17.5 6H2.5ZM4 8v6m4-6v6m4-6v6m4-6v6M2.5 17h15M3.5 14.5h13" />
          </svg>
          <span><span className="visually-hidden">Affiliation: </span>{affiliation}</span>
        </p>

        <p className="tutor-course">{course.name}</p>
        <p id={bioId} className={`tutor-bio${detailsOpen ? ' is-expanded' : ''}`}>{tutor.bio}</p>

        <div className="tutor-summary-row">
          <div className="tutor-rating">
            <TutorRating tutor={tutor} />
          </div>
          <button
            className="show-tutor-details"
            type="button"
            aria-expanded={detailsOpen}
            aria-controls={`${bioId} ${detailsId}`}
            aria-label={`${detailsOpen ? 'Show less' : 'Show more'} about ${tutor.name}`}
            onClick={() => setDetailsOpen((open) => !open)}
          >
            {detailsOpen ? 'Show less' : 'Show more'}
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={detailsOpen ? 'm4 10 4-4 4 4' : 'm4 6 4 4 4-4'} />
            </svg>
          </button>
        </div>

        <dl className="tutor-support-details" id={detailsId} hidden={!detailsOpen}>
          <div><dt>Approval</dt><dd>{canRequest ? 'Approved to tutor this subject' : 'Not approved to tutor this subject'}</dd></div>
          <div><dt>Support</dt><dd>{supportLevels}</dd></div>
          <div><dt>Languages</dt><dd>{teachingLanguages}</dd></div>
        </dl>

        <div className="tutor-next-session">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d={canRequest ? 'M10 6v4l2.5 1.5' : 'M10 9v4m0-7v.01'} />
          </svg>
          {!canRequest ? <span className="tutor-approval-required">Subject approval required</span> : nextSession ? (
            <div className="tutor-session-summary">
              <span className="tutor-session-when">{nextSession.day}, {nextSession.time}</span>
              <span className="tutor-session-format">{nextSession.duration} min · {nextSession.format}{nextSession.format === 'Group' ? ` · ${nextSession.availableSeats} ${nextSession.availableSeats === 1 ? 'seat' : 'seats'} left` : ''}</span>
            </div>
          ) : <span>No upcoming sessions</span>}
        </div>

        <div className="tutor-card-actions">
          <span className="free-tutoring">Free tutoring</span>
          <AppLink className="view-sessions-button" href={getTutorHref(tutor.id, canRequest ? 'sessions' : 'profile')} data-focus-key={`tutor-${tutor.id}-sessions`} aria-haspopup="dialog" onNavigate={() => onOpenTutor(tutor, canRequest ? 'sessions' : 'profile')}>
            {canRequest ? 'View sessions' : 'View profile'}
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12m-5-5 5 5-5 5" /></svg>
          </AppLink>
        </div>
      </div>
    </article>
  )
}

export default TutorCard
