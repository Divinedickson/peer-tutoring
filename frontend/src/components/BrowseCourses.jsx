import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import AppLink from './AppLink.jsx'
import { authClient } from '../services/authClient.js'
import { createCourseDirectory, filterCourses } from '../services/courseDirectory.js'
import subjectArtwork from '../assets/subjects.webp'
import { courseArtworkPosition } from '../utils/courseArtwork.js'
import './BrowseCourses.css'

export function CourseResults({ courses, query }) {
  const visible = filterCourses(courses, query)
  if (!courses.length) return <p role="status">No active courses are available yet.</p>
  if (!visible.length) return <p role="status">No courses match your search.</p>
  return <>
    <div className="course-directory-results-heading"><h2 aria-live="polite">{visible.length} {visible.length === 1 ? 'course' : 'courses'}</h2></div>
    <ul className="course-directory-grid" aria-label="Courses">{visible.map((course) => <li key={course.id}>
      <article className="directory-course-card live-course-card">
        <div className="directory-course-image" aria-hidden="true" style={{ backgroundImage: `url("${subjectArtwork}")`, backgroundPosition: courseArtworkPosition(course) }} />
        <div className="directory-course-content">
          <p className="live-course-code">{course.code}</p>
          <h3 className="directory-course-name">{course.title}</h3>
        </div>
      </article>
    </li>)}</ul>
  </>
}

// Keyed by account ID in App so restored/sign-switched accounts get fresh state.
export default function BrowseCourses({ auth, signInHref, onSignIn, headingRef }) {
  const userId = auth.user?.id
  const [directory] = useState(() => createCourseDirectory(userId))
  const state = useSyncExternalStore(directory.subscribe, directory.getSnapshot, directory.getSnapshot)
  const [query, setQuery] = useState('')
  const searchId = useId()
  useEffect(() => {
    if (!userId) return
    directory.start()
    return directory.stop
  }, [directory, userId])
  function signInAgain() {
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }
  return <section className="course-directory" aria-labelledby="page-title">
    <div className="course-directory-introduction">
      <h1 ref={headingRef} tabIndex={-1} id="page-title">Browse courses</h1>
      <p>Active courses at approved universities. Courses stay listed even when no tutor has an available session.</p>
    </div>
    {!userId ? <div className="course-directory-empty">
      <p role="status">{auth.phase === 'checking' ? 'Checking your sign-in...' : 'Sign in to browse courses.'}</p>
      {auth.phase !== 'checking' && <AppLink className="application-secondary" href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}
    </div> : <>
      <div className="course-directory-controls">
        <form className="course-directory-search" role="search" aria-label="Search courses" onSubmit={(event) => event.preventDefault()}>
          <label className="visually-hidden" htmlFor={searchId}>Search by course name or code</label>
          <input id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by course name or code" />
        </form>
        <div className="live-course-filters">
          <button type="button" className="application-secondary" onClick={() => setQuery('')}>Clear search</button>
          <button type="button" className="application-secondary" onClick={directory.refresh} disabled={state.phase === 'loading' || state.error?.code === 'signin'}>Refresh courses</button>
        </div>
      </div>
      {state.phase === 'loading' && <p role="status">Loading courses...</p>}
      {state.error && <div className="course-directory-empty" role="alert"><p>{state.error.message}</p>
        {state.error.code === 'signin' && <AppLink className="application-secondary" href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}
      </div>}
      {state.phase === 'ready' && <CourseResults courses={state.courses} query={query} />}
    </>}
  </section>
}
