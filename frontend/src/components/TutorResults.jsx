import { useId } from 'react'
import TutorCard from './TutorCard.jsx'
import { tutorSortOptions } from '../utils/tutorDiscovery.js'
import './TutorResults.css'

function TutorResults({ tutors, coursesById, onClearFilters, timeZoneLabel, headingRef, onOpenTutor, sort, onSortChange, recoveryOptions, hasSearch, hasFilters, hasConstraints, onEditSearch, onEditFilters, onBrowseCourses, getTutorHref }) {
  const sortId = useId()
  const sortHintId = useId()
  const upcomingCount = tutors.reduce((total, tutor) => total + tutor.sessions.length, 0)
  const sortHint = tutorSortOptions.find((option) => option.value === sort)?.description

  return (
    <section className="tutor-results" aria-labelledby="tutor-results-title">
      <div className="tutor-results-heading">
        <h2 ref={headingRef} tabIndex={-1} id="tutor-results-title" aria-live="polite" aria-atomic="true">
          {tutors.length} {tutors.length === 1 ? 'tutor' : 'tutors'}<span className="tutor-results-title-suffix"> to learn with</span>
        </h2>
        <div className="tutor-sort-field">
          <label htmlFor={sortId} className="visually-hidden">Sort tutors</label>
          <select id={sortId} value={sort} onChange={(event) => onSortChange(event.target.value)} aria-describedby={sortHintId}>
            {tutorSortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <span id={sortHintId} className="visually-hidden">{sortHint}</span>
        </div>
        <div className="tutor-results-context">
          <span className="sample-profiles-label">Sample profiles</span>
          <p>{upcomingCount} upcoming {upcomingCount === 1 ? 'time' : 'times'}<span className="results-context-divider" aria-hidden="true"> · </span><span><span className="results-time-prefix">Times in </span>{timeZoneLabel}</span></p>
        </div>
      </div>

      {tutors.length > 0 ? (
        <div className="tutor-card-grid">
          {tutors.map((tutor) => (
            <TutorCard key={tutor.id} tutor={tutor} course={coursesById[tutor.courseId]} onOpenTutor={onOpenTutor} getTutorHref={getTutorHref} />
          ))}
        </div>
      ) : (
        <div className="no-tutors">
          <span className="no-tutors-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5M8 10.5h5" /></svg>
          </span>
          <h3>{hasConstraints ? 'No tutors match all of those choices.' : 'No tutors to show yet.'}</h3>
          <p>{recoveryOptions.length > 0
            ? 'Try one adjustment below. Your course, search, and other filters will stay as they are.'
            : hasSearch
              ? 'Try a different subject, topic, or tutor name. You can edit your search or adjust your filters.'
              : hasFilters
                ? 'A single filter change isn’t enough to find a match. Try adjusting a few choices.'
                : 'Explore the course list to find another place to start.'}</p>
          {recoveryOptions.length > 0 && (
            <ul className="tutor-recovery-options" aria-label="Suggested filter changes">
              {recoveryOptions.map((option) => (
                <li key={option.key}>
                  <button type="button" onClick={() => onEditFilters(option.key)}>
                    <span className="tutor-recovery-description"><strong>{option.label}</strong><span>Remove {option.removedLabel}</span></span>
                    <span className="tutor-recovery-count">{option.count} {option.count === 1 ? 'tutor' : 'tutors'}<span aria-hidden="true"> →</span></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="no-tutors-actions">
            {hasSearch && <button className="recovery-secondary-button" type="button" onClick={onEditSearch}>Edit search</button>}
            {hasFilters && <button className="recovery-secondary-button" type="button" onClick={() => onEditFilters()}>Adjust filters</button>}
            {!hasFilters && !hasSearch && <button className="recovery-secondary-button" type="button" onClick={onBrowseCourses}>Browse courses</button>}
            {hasConstraints && <button className="recovery-clear-button" type="button" onClick={onClearFilters}>Clear search and filters</button>}
          </div>
        </div>
      )}
    </section>
  )
}

export default TutorResults