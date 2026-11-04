import { useRef, useState } from 'react'
import Header from './components/Header.jsx'
import SubjectHero from './components/SubjectHero.jsx'
import TutorSearch from './components/TutorSearch.jsx'
import CourseShortcuts from './components/CourseShortcuts.jsx'
import TutorResults from './components/TutorResults.jsx'
import { courses, popularCourses } from './data/courses.js'
import { tutors } from './data/tutors.js'
import { matchesTutorQuery } from './utils/tutorSearch.js'
import './App.css'

const coursesById = Object.fromEntries(courses.map((course) => [course.id, course]))

const pages = {
  browse: {
    title: 'Browse courses',
    description: 'Explore college subjects and practical skills to find the help you need.',
  },
  sessions: {
    title: 'My sessions',
    description: 'Your upcoming tutoring sessions and past learning, together in one place.',
  },
  teach: {
    title: 'Become a tutor',
    description: 'Share what you know and help someone take their next step.',
  },
}

function App() {
  const [activePage, setActivePage] = useState('tutors')
  const [searchInput, setSearchInput] = useState('')
  const [selectedCourseId, setSelectedCourseId] = useState('')
  const [selectedTutorId, setSelectedTutorId] = useState('')
  const searchInputRef = useRef(null)
  const page = pages[activePage]
  const searchTerm = searchInput.trim()
  const showCourseSummary = selectedCourseId && !popularCourses.some((course) => course.id === selectedCourseId)

  const filteredTutors = tutors.filter((tutor) => {
    const matchesCourse = !selectedCourseId || tutor.courseId === selectedCourseId
    const matchesTutor = !selectedTutorId || tutor.id === selectedTutorId
    return matchesCourse && matchesTutor && matchesTutorQuery(tutor, coursesById[tutor.courseId], searchTerm)
  })

  function clearFilters() {
    setSelectedCourseId('')
    clearSearch()
  }

  function selectCourse(courseId) {
    setSelectedCourseId((current) => current === courseId ? '' : courseId)
    if (selectedTutorId) setSearchInput('')
    setSelectedTutorId('')
  }

  function updateSearch(value) {
    setSearchInput(value)
    setSelectedTutorId('')
  }

  function selectSearchSuggestion(suggestion) {
    setSelectedTutorId(suggestion.type === 'tutor' ? suggestion.tutorId : '')
    setSelectedCourseId(suggestion.type === 'tutor' ? '' : suggestion.courseId)
    setSearchInput(suggestion.type === 'course' ? '' : suggestion.type === 'tutor' ? suggestion.label : suggestion.topic)
  }

  function clearSearch() {
    setSearchInput('')
    setSelectedTutorId('')
    searchInputRef.current?.focus()
  }

  return (
    <div className="app-shell">
      <Header activePage={activePage} onNavigate={setActivePage} />

      <main className="main-content" id="main-content">
        {activePage === 'tutors' ? (
          <>
            <SubjectHero />
            <TutorSearch
              value={searchInput}
              onChange={updateSearch}
              onSelectSuggestion={selectSearchSuggestion}
              inputRef={searchInputRef}
              courses={courses}
              tutors={tutors}
            />
            <CourseShortcuts
              courses={popularCourses}
              selectedCourseId={selectedCourseId}
              onSelect={selectCourse}
            />
            {showCourseSummary && (
              <div className="search-summary">
                <span>Course: <strong>{coursesById[selectedCourseId].name}</strong></span>
                <button type="button" onClick={() => setSelectedCourseId('')}>Clear course filter</button>
              </div>
            )}
            {searchTerm && (
              <div className="search-summary">
                <span>{selectedTutorId ? 'Tutor' : 'Search'}: <strong>{searchTerm}</strong></span>
                <button type="button" onClick={clearSearch}>Clear search</button>
              </div>
            )}
            <TutorResults
              tutors={filteredTutors}
              coursesById={coursesById}
              onClearFilters={clearFilters}
            />
          </>
        ) : (
          <section className="page-introduction" aria-labelledby="page-title">
            <h1 id="page-title">{page.title}</h1>
            <p>{page.description}</p>
          </section>
        )}
      </main>
    </div>
  )
}

export default App
