import { useEffect, useRef, useState } from 'react'
import Header from './components/Header.jsx'
import SignIn from './components/SignIn.jsx'
import CreateAccount from './components/CreateAccount.jsx'
import CreateSession from './components/CreateSession.jsx'
import AvailableSessions from './components/AvailableSessions.jsx'
import MyBookings from './components/MyBookings.jsx'
import TutorSessions from './components/TutorSessions.jsx'
import VerifyStudentEmail from './components/VerifyStudentEmail.jsx'
import StudentStatus from './components/StudentStatus.jsx'
import useStudentProfile from './hooks/useStudentProfile.js'
import useAuth from './hooks/useAuth.js'
import SubjectHero from './components/SubjectHero.jsx'
import TutorSearch from './components/TutorSearch.jsx'
import CourseShortcuts from './components/CourseShortcuts.jsx'
import TutorFilters, { ActiveTutorFilters } from './components/TutorFilters.jsx'
import TutorResults from './components/TutorResults.jsx'
import BrowseCourses from './components/BrowseCourses.jsx'
import BecomeTutor from './components/BecomeTutor.jsx'
import BookingPanel from './components/BookingPanel.jsx'
import MySessions from './components/MySessions.jsx'
import AppLink from './components/AppLink.jsx'
import useAppNavigation from './hooks/useAppNavigation.js'
import useMotionPreference from './hooks/useMotionPreference.js'
import useThemePreference from './hooks/useThemePreference.js'
import { navigationHref } from './utils/navigation.js'
import { schoolSearchKey } from './utils/schoolSelection.js'
import { getTopicSelectionIssue } from './utils/bookingTopics.js'
import { createExampleBookings } from './data/bookingExamples.js'
import { createPreviewRequest, getBookingStatus, getSessionRequestIssue, loadPreviewRequests, savePreviewRequests } from './utils/bookingPreview.js'
import { courses, popularCourses } from './data/courses.js'
import { tutors } from './data/tutors.js'
import { universities } from './data/filterOptions.js'
import { getTutorRecoveryOptions, matchTutorSearch, sortTutors } from './utils/tutorDiscovery.js'
import { defaultTutorFilters, filterTutors, formatTutorSessions, getFilterChips, hasSessionFilters, localDateKey } from './utils/tutorFilters.js'
import './App.css'

const coursesById = Object.fromEntries(courses.map((course) => [course.id, course]))
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const timeZoneLabel = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'longGeneric' })
  .formatToParts(new Date()).find((part) => part.type === 'timeZoneName').value

function MissingPage({ profile, hrefForPage, onNavigate }) {
  return (
    <section className="missing-page page-introduction" aria-labelledby="page-title">
      <span className="booking-eyebrow">Let’s find your next step</span>
      <h1 id="page-title" tabIndex={-1}>{profile ? 'This tutor profile isn’t available.' : 'We couldn’t find that page.'}</h1>
      <p>{profile ? 'The profile may have changed or the link may be incomplete. You can find another tutor or browse courses.' : 'Check the address, or continue with the courses and tutors below.'}</p>
      <div className="missing-page-actions">
        <AppLink className="booking-primary" href={hrefForPage('tutors')} onNavigate={() => onNavigate('tutors')}>Find a tutor</AppLink>
        <AppLink className="booking-secondary" href={hrefForPage('browse')} onNavigate={() => onNavigate('browse')}>Browse courses</AppLink>
      </div>
    </section>
  )
}

function App() {
  const auth = useAuth()
  const studentProfile = useStudentProfile(auth.user)
  const motion = useMotionPreference()
  const theme = useThemePreference()
  const navigation = useAppNavigation()
  const { activePage, profileId, profileSection, searchInput, selectedCourseId, selectedTutorId, tutorSort, browseQuery, browseCategory, sessionsView, showExamples } = navigation.state
  // URL school fields are legacy search preferences, never account identity.
  const sampleSchool = studentProfile.verified ? universities.find((school) => schoolSearchKey(school.name) === schoolSearchKey(studentProfile.schoolName)) : null
  const learnerSchoolId = studentProfile.verified ? sampleSchool?.id || 'other' : ''
  const learnerSchoolName = studentProfile.verified ? studentProfile.schoolName : ''
  const filters = studentProfile.verified ? navigation.state.filters : { ...navigation.state.filters, school: '' }
  const [requests, setRequests] = useState(loadPreviewRequests)
  const requestsRef = useRef(requests)
  const [storageAvailable, setStorageAvailable] = useState(true)
  const [exampleBookings] = useState(() => createExampleBookings(tutors))
  const [now, setNow] = useState(() => new Date())
  const searchInputRef = useRef(null)
  const resultsHeadingRef = useRef(null)
  const resultsColumnRef = useRef(null)
  const filterControlsRef = useRef(null)
  const browseHeadingRef = useRef(null)
  const sessionsHeadingRef = useRef(null)
  const signInHeadingRef = useRef(null)
  const searchTerm = searchInput.trim()
  const context = { timeZone, now, learnerSchoolId, learnerSchoolName }
  const displayTutors = formatTutorSessions(tutors, context)
  const tutorsById = Object.fromEntries(displayTutors.map((tutor) => [tutor.id, tutor]))
  const openedTutor = profileId && Object.hasOwn(tutorsById, profileId) ? tutorsById[profileId] : null
  const missingPage = activePage === 'not-found' || Boolean(profileId && !openedTutor)
  const matchingSessionIds = openedTutor && activePage === 'tutors' && hasSessionFilters(filters)
    ? filterTutors([openedTutor], filters, context)[0]?.sessions.map((session) => session.id) || [] : null
  const tutorsMatchingFilters = filterTutors(displayTutors, filters, context)
  const searchCriteria = { courseId: selectedCourseId, tutorId: selectedTutorId, query: searchTerm }
  const filteredTutors = matchTutorSearch(tutorsMatchingFilters, coursesById, searchCriteria)
  const sortedTutors = sortTutors(filteredTutors, tutorSort, now)
  const recoveryOptions = filteredTutors.length === 0
    ? getTutorRecoveryOptions(displayTutors, filters, { context, coursesById, criteria: searchCriteria, universities }) : []
  const filterChips = getFilterChips(filters, { universities, learnerSchoolId, learnerSchoolName })
  const activeChips = [
    ...(selectedCourseId ? [{ key: 'course', label: `Course: ${coursesById[selectedCourseId].name}` }] : []),
    ...(searchTerm ? [{ key: 'search', label: `${selectedTutorId ? 'Tutor' : 'Search'}: ${searchTerm}` }] : []),
    ...filterChips,
  ]

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    const title = missingPage ? 'Page unavailable' : activePage === 'mySessions' ? 'My Sessions' : activePage === 'myBookings' ? 'My Bookings' : activePage === 'availableSessions' ? 'Available sessions' : activePage === 'createSession' ? 'Create session' : openedTutor ? `${openedTutor.name} · ${coursesById[openedTutor.courseId].name}`
      : activePage === 'register' ? 'Create account' : activePage === 'verify' ? 'Verify school email' : activePage === 'student' ? 'Student school details' : activePage === 'signin' ? 'Sign in' : activePage === 'browse' ? 'Browse courses' : activePage === 'sessions' ? 'My sessions' : activePage === 'teach' ? 'Become a tutor' : 'Find a tutor'
    document.title = `${title} | StudyCircle`
  }, [activePage, openedTutor?.id, missingPage])

  useEffect(() => {
    if (activePage === 'signin' && auth.user) navigation.completeSignIn()
  }, [activePage, auth.user?.id])

  function hrefForPage(activePage) {
    return navigationHref({ ...navigation.state, activePage, profileId: '', signInReturnTo: ['signin', 'register', 'verify'].includes(navigation.state.activePage) ? navigation.state.signInReturnTo : navigationHref(navigation.state) })
  }

  function getTutorHref(tutorId, section = 'profile') {
    return navigationHref({ ...navigation.state, activePage: activePage === 'sessions' ? 'sessions' : 'tutors', profileId: tutorId, profileSection: section })
  }

  function getCourseHref(courseId) {
    return navigationHref({ ...navigation.state, activePage: 'tutors', profileId: '', selectedCourseId: courseId, selectedTutorId: '', searchInput: '', filters: defaultTutorFilters })
  }

  function openTutor(tutor, section = 'profile') {
    navigation.update({ profileId: tutor.id, profileSection: section }, { push: true, profile: true })
  }

  function commitRequests(nextRequests) {
    requestsRef.current = nextRequests
    setStorageAvailable(savePreviewRequests(nextRequests))
    setRequests(nextRequests)
  }

  async function requestSession(tutor, session, note, { signal, learningFocus } = {}) {
    // The future API adapter can replace this local operation. No network request
    // or artificial waiting time is introduced for the preview.
    await Promise.resolve()
    if (signal?.aborted) return { aborted: true }
    const originalTutor = tutors.find((profile) => profile.id === tutor.id)
    const issue = getSessionRequestIssue(originalTutor, session, requestsRef.current, new Date())
    if (issue) { setNow(new Date()); return { error: issue.message, code: issue.code } }
    const topicIssue = getTopicSelectionIssue(originalTutor.courseId, learningFocus)
    if (topicIssue) return { error: topicIssue, code: 'topics-required' }
    const booking = createPreviewRequest(originalTutor, session, note, { learningFocus })
    commitRequests([...requestsRef.current, booking])
    return { booking }
  }

  function withdrawRequest(id) {
    const booking = requestsRef.current.find((request) => request.id === id)
    if (!booking || getBookingStatus(booking) !== 'pending') return false
    commitRequests(requestsRef.current.map((request) => request.id === id ? { ...request, status: 'cancelled' } : request))
    return true
  }

  function browseOtherCourses() {
    navigation.update({ profileId: '', activePage: 'browse', browseQuery: '', browseCategory: '' }, { push: true, intent: 'top' })
  }

  function viewMySessions() {
    navigation.update({ profileId: '', activePage: 'sessions', sessionsView: 'pending' }, { push: true, intent: 'top' })
  }

  function navigatePage(nextPage) {
    if (['signin', 'register', 'verify'].includes(nextPage)) { navigation.beginAccountAccess(nextPage); return }
    navigation.update({ activePage: nextPage, profileId: '' }, { push: nextPage !== activePage || Boolean(profileId), intent: 'top' })
  }

  function selectDirectoryCourse(courseId) {
    navigation.update({ activePage: 'tutors', profileId: '', selectedCourseId: courseId, selectedTutorId: '', searchInput: '', filters: defaultTutorFilters }, { push: true, intent: 'results' })
  }

  function focusResults() {
    requestAnimationFrame(() => resultsHeadingRef.current?.focus({ preventScroll: true }))
  }

  function showFilteredResults() {
    resultsColumnRef.current?.scrollIntoView({ block: 'start' })
    resultsHeadingRef.current?.focus({ preventScroll: true })
  }

  function clearFilters() {
    navigation.update({ filters: defaultTutorFilters, selectedCourseId: '', selectedTutorId: '', searchInput: '' })
  }

  function changedFilters(current, key, value) {
    if (key === 'date') return { ...current, date: value, availability: value ? 'date' : '' }
    if (key === 'availability') return { ...current, availability: value, date: value === 'date' ? current.date || localDateKey(new Date(), timeZone) : '' }
    return { ...current, [key]: value }
  }

  function updateFilter(key, value) {
    if (key === 'school' && value === 'my-school' && !studentProfile.verified) return
    navigation.update((current) => ({ learnerSchoolId, learnerSchoolName, filters: changedFilters(current.filters, key, value) }))
  }

  function removeFilter(key) {
    if (key === 'course') navigation.update({ selectedCourseId: '' })
    else if (key === 'search') navigation.update({ searchInput: '', selectedTutorId: '' })
    else updateFilter(key, '')
    focusResults()
  }

  function editFilters(key) {
    if (key) removeFilter(key)
    else filterControlsRef.current?.open()
  }

  function editSearch() {
    requestAnimationFrame(() => {
      searchInputRef.current?.scrollIntoView({ block: 'center' })
      searchInputRef.current?.focus({ preventScroll: true })
    })
  }

  function selectCourse(courseId) {
    navigation.update((current) => ({ selectedCourseId: current.selectedCourseId === courseId ? '' : courseId, searchInput: current.selectedTutorId ? '' : current.searchInput, selectedTutorId: '' }))
  }

  function updateSearch(value) {
    navigation.update({ searchInput: value, selectedTutorId: '' })
  }

  function selectSearchSuggestion(suggestion) {
    navigation.update({ selectedTutorId: suggestion.type === 'tutor' ? suggestion.tutorId : '', selectedCourseId: suggestion.type === 'tutor' ? '' : suggestion.courseId,
      searchInput: suggestion.type === 'course' ? '' : suggestion.type === 'tutor' ? suggestion.label : suggestion.topic })
  }


  return (
    <div className="app-shell">
      <Header activePage={activePage} onNavigate={navigatePage} hrefForPage={hrefForPage} motion={motion} theme={theme} auth={auth} />
      <main className="main-content" id="main-content">
        {missingPage ? <MissingPage profile={Boolean(profileId)} hrefForPage={hrefForPage} onNavigate={navigatePage} /> : activePage === 'signin' ? (
          <SignIn auth={auth} returnHref={navigation.state.signInReturnTo} onReturn={navigation.completeSignIn} headingRef={signInHeadingRef} registerHref={hrefForPage('register')} onRegister={() => navigatePage('register')} />
        ) : activePage === 'register' && !auth.user ? (
          <CreateAccount signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} headingRef={signInHeadingRef} />
        ) : activePage === 'verify' ? (
          <VerifyStudentEmail signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} onVerified={studentProfile.refresh} />
        ) : activePage === 'createSession' ? (
          <CreateSession key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} />
        ) : activePage === 'availableSessions' ? (
          <AvailableSessions key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} myBookingsHref={hrefForPage('myBookings')} onMyBookings={() => navigatePage('myBookings')} />
        ) : activePage === 'myBookings' ? (
          <MyBookings key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} />
        ) : activePage === 'mySessions' ? (
          <TutorSessions key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} />
        ) : activePage === 'student' || activePage === 'register' ? (
          <StudentStatus user={auth.user} profile={studentProfile} hrefForPage={hrefForPage} onNavigate={navigatePage} />
        ) : activePage === 'tutors' ? (
          <>
            <SubjectHero />
            <TutorSearch
              value={searchInput}
              onChange={updateSearch}
              onSelectSuggestion={selectSearchSuggestion}
              inputRef={searchInputRef}
              courses={courses}
              tutors={tutorsMatchingFilters}
              timeZoneLabel={timeZoneLabel}
            />
            <CourseShortcuts courses={popularCourses} selectedCourseId={selectedCourseId} onSelect={selectCourse} />
            <div className="tutor-discovery">
              <TutorFilters
                controlsRef={filterControlsRef}
                filters={filters}
                onChange={updateFilter}
                onClearAll={clearFilters}
                universities={universities}
                learnerSchoolId={learnerSchoolId}
                learnerSchoolName={learnerSchoolName}
                schoolVerified={studentProfile.verified}
                schoolStatusHref={hrefForPage('student')}
                onSchoolStatus={() => navigatePage('student')}
                timeZoneLabel={timeZoneLabel}
                today={localDateKey(now, timeZone)}
                activeCount={filterChips.length}
                resultCount={filteredTutors.length}
                onShowResults={showFilteredResults}
              />
              <div className="tutor-results-column" ref={resultsColumnRef}>
                <ActiveTutorFilters chips={activeChips} onRemove={removeFilter} onClearAll={() => { clearFilters(); focusResults() }} />
                <TutorResults
                  tutors={sortedTutors}
                  coursesById={coursesById}
                  onClearFilters={() => { clearFilters(); focusResults() }}
                  timeZoneLabel={timeZoneLabel}
                  headingRef={resultsHeadingRef}
                  onOpenTutor={openTutor}
                  getTutorHref={getTutorHref}
                  sort={tutorSort}
                  onSortChange={(tutorSort) => navigation.update({ tutorSort })}
                  recoveryOptions={recoveryOptions}
                  hasSearch={Boolean(searchTerm)}
                  hasFilters={filterChips.length > 0}
                  hasConstraints={activeChips.length > 0}
                  onEditSearch={editSearch}
                  onEditFilters={editFilters}
                  onBrowseCourses={() => navigatePage('browse')}
                />
              </div>
            </div>
          </>
        ) : activePage === 'sessions' ? (
          <MySessions
            requests={requests}
            examples={exampleBookings}
            showExamples={showExamples}
            onToggleExamples={() => navigation.update({ showExamples: !showExamples })}
            view={sessionsView}
            onViewChange={(sessionsView) => navigation.update({ sessionsView })}
            tutorsById={tutorsById}
            coursesById={coursesById}
            timeZone={timeZone}
            timeZoneLabel={timeZoneLabel}
            now={now}
            headingRef={sessionsHeadingRef}
            storageAvailable={storageAvailable}
            onOpenTutor={openTutor}
            getTutorHref={getTutorHref}
            onWithdraw={withdrawRequest}
            onFindTutor={() => navigatePage('tutors')}
          />
        ) : activePage === 'browse' ? (
          <BrowseCourses
            courses={courses}
            tutors={tutors}
            query={browseQuery}
            onQueryChange={(browseQuery) => navigation.update({ browseQuery })}
            category={browseCategory}
            onCategoryChange={(browseCategory) => navigation.update({ browseCategory })}
            onSelectCourse={selectDirectoryCourse}
            getCourseHref={getCourseHref}
            headingRef={browseHeadingRef}
          />
        ) : (
          <BecomeTutor key={auth.user?.id || 'guest'} user={auth.user} studentProfile={studentProfile} schoolStatusHref={hrefForPage('student')} onSchoolStatus={() => navigatePage('student')} tutorHref={hrefForPage('tutors')} onFindTutor={() => navigatePage('tutors')} />
        )}
      </main>
      {openedTutor && (
        <BookingPanel
          key={`${navigation.entryId}:${openedTutor.id}`}
          tutor={openedTutor}
          course={coursesById[openedTutor.courseId]}
          initialSection={profileSection}
          draftKey={navigation.entryId}
          initialScroll={navigation.panelScroll}
          onPanelScroll={navigation.rememberPanelScroll}
          profileUrl={new URL(getTutorHref(openedTutor.id), window.location.origin).href}
          onSectionChange={(section) => navigation.update({ profileSection: section === 'profile' ? 'profile' : 'sessions' })}
          matchingSessionIds={matchingSessionIds}
          timeZone={timeZone}
          timeZoneLabel={timeZoneLabel}
          now={now}
          requests={requests}
          onCreateRequest={requestSession}
          onClose={navigation.closeProfile}
          onViewMySessions={viewMySessions}
          onBrowseCourses={browseOtherCourses}
          signInHref={hrefForPage('signin')}
          onSignIn={navigation.beginSignIn}
          signedIn={Boolean(auth.user)}
        />
      )}
    </div>
  )
}

export default App
