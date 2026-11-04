import TutorCard from './TutorCard.jsx'
import './TutorResults.css'

function TutorResults({ tutors, coursesById, onClearFilters }) {
  return (
    <section className="tutor-results" aria-labelledby="tutor-results-title">
      <div className="tutor-results-heading">
        <div>
          <h2 id="tutor-results-title" aria-live="polite" aria-atomic="true">
            {tutors.length} {tutors.length === 1 ? 'tutor' : 'tutors'} to learn with
          </h2>
          <p>Online sessions · Times in Eastern Time</p>
        </div>
        <span className="sample-profiles-label">Sample profiles</span>
      </div>

      {tutors.length > 0 ? (
        <div className="tutor-card-grid">
          {tutors.map((tutor) => (
            <TutorCard key={tutor.id} tutor={tutor} course={coursesById[tutor.courseId]} />
          ))}
        </div>
      ) : (
        <div className="no-tutors">
          <h3>No tutors match those filters.</h3>
          <p>Try another subject or clear your search and course selection.</p>
          <button type="button" onClick={onClearFilters}>Clear filters</button>
        </div>
      )}
    </section>
  )
}

export default TutorResults
