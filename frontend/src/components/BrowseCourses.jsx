import { useId, useRef } from 'react'
import subjectArtwork from '../assets/subjects.webp'
import AppLink from './AppLink.jsx'
import './BrowseCourses.css'

const categories = [
  { value: '', label: 'All courses' },
  { value: 'college', label: 'College subjects' },
  { value: 'skills', label: 'Practical skills' },
]

function normalized(text) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

function BrowseCourses({ courses, tutors, query, onQueryChange, category, onCategoryChange, onSelectCourse, headingRef, getCourseHref }) {
  const searchId = useId()
  const courseIdPrefix = useId()
  const inputRef = useRef(null)
  const queryWords = normalized(query).split(/\s+/).filter(Boolean)
  const courseTutors = Object.fromEntries(courses.map((course) => [course.id, tutors.filter((tutor) => tutor.courseId === course.id)]))
  const matchingCourses = courses.filter((course) => {
    const topics = courseTutors[course.id].flatMap((tutor) => tutor.topics)
    const searchText = normalized([course.name, course.description, ...topics].join(' '))
    return queryWords.every((word) => searchText.includes(word))
  })
  const visibleCourses = matchingCourses.filter((course) => !category || course.category === category)

  function clearCourseFilters() {
    onQueryChange('')
    onCategoryChange('')
    inputRef.current?.focus()
  }

  return (
    <section className="course-directory" aria-labelledby="page-title">
      <div className="course-directory-introduction">
        <h1 ref={headingRef} tabIndex={-1} id="page-title">Browse courses</h1>
        <p>College subjects and practical skills. Choose a course to find a peer who can help.</p>
      </div>

      <div className="course-directory-controls">
        <form className="course-directory-search" role="search" aria-label="Search courses" onSubmit={(event) => event.preventDefault()}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
          <label className="visually-hidden" htmlFor={searchId}>Search a course or topic</label>
          <input
            id={searchId}
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search a course or topic"
            autoComplete="off"
            aria-describedby={`${searchId}-hint`}
          />
          {query && <button className="course-search-clear" type="button" aria-label="Clear course search" onClick={() => { onQueryChange(''); inputRef.current?.focus() }}><span aria-hidden="true">×</span></button>}
        </form>
        <span className="visually-hidden" id={`${searchId}-hint`}>Courses update as you type. You can search subject names or topics such as subnetting and essay writing.</span>
        <div className="course-directory-categories" role="group" aria-label="Course categories">
          {categories.map((option) => {
            const count = matchingCourses.filter((course) => !option.value || course.category === option.value).length
            return (
              <button key={option.value} type="button" className="course-category-button" aria-pressed={category === option.value} onClick={() => onCategoryChange(option.value)}>
                <span>{option.label}</span><span className="course-category-count">{count}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="course-directory-results-heading">
        <h2 aria-live="polite" aria-atomic="true">{visibleCourses.length} {visibleCourses.length === 1 ? 'course' : 'courses'}</h2>
        <span className="course-directory-sample-label">Sample catalog</span>
      </div>
      {visibleCourses.length > 0 ? (
        <ul className="course-directory-grid" aria-label="Courses">
          {visibleCourses.map((course) => {
            const count = courseTutors[course.id].length
            const id = `${courseIdPrefix}-${course.id}`
            const categoryLabel = course.category === 'college' ? 'College subject' : 'Practical skill'
            return (
              <li key={course.id}>
                <AppLink
                  className="directory-course-card"
                  href={count > 0 ? getCourseHref(course.id) : undefined}
                  data-focus-key={`course-${course.id}`}
                  aria-disabled={count === 0 || undefined}
                  tabIndex={count === 0 ? -1 : undefined}
                  onNavigate={() => { if (count > 0) onSelectCourse(course.id) }}
                  aria-label={`Find tutors for ${course.name}`}
                  aria-describedby={`${id}-category ${id}-description ${id}-count`}
                >
                  <span className="directory-course-image" aria-hidden="true" style={{ backgroundImage: `url("${subjectArtwork}")`, backgroundPosition: `${(course.artIndex % 3) * 50}% ${course.artIndex < 3 ? 20 : 80}%` }}>
                    <span className="directory-course-category">{categoryLabel}</span>
                  </span>
                  <span className="directory-course-content">
                    <span className="visually-hidden" id={`${id}-category`}>{categoryLabel}</span>
                    <span className="directory-course-name">{course.name}</span>
                    <span className="directory-course-description" id={`${id}-description`}>{course.description}</span>
                    <span className="directory-course-footer">
                      <span id={`${id}-count`}>{count} {count === 1 ? 'tutor' : 'tutors'} · Free tutoring</span>
                      <span className="directory-course-action">
                        {count > 0 ? 'Find tutors' : 'No tutors yet'}
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12m-5-5 5 5-5 5" /></svg>
                      </span>
                    </span>
                  </span>
                </AppLink>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="course-directory-empty">
          <h3>No courses match these filters.</h3>
          <p>Try another subject or topic, or choose a different category.</p>
          <button type="button" onClick={clearCourseFilters}>Clear course filters</button>
        </div>
      )}
    </section>
  )
}

export default BrowseCourses
