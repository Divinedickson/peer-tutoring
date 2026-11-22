import { useEffect, useRef } from 'react'
import Header from './components/Header.jsx'
import Assistant from './components/Assistant.jsx'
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
import BrowseCourses from './components/BrowseCourses.jsx'
import BecomeTutor from './components/BecomeTutor.jsx'
import AppLink from './components/AppLink.jsx'
import useAppNavigation from './hooks/useAppNavigation.js'
import useMotionPreference from './hooks/useMotionPreference.js'
import useThemePreference from './hooks/useThemePreference.js'
import { navigationHref } from './utils/navigation.js'
import './App.css'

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
  const { activePage, profileId } = navigation.state
  const browseHeadingRef = useRef(null)
  const signInHeadingRef = useRef(null)
  const missingPage = activePage === 'not-found' || Boolean(profileId)

  useEffect(() => {
    const title = missingPage ? 'Page unavailable' : activePage === 'mySessions' ? 'My Sessions' : activePage === 'myBookings' ? 'My Bookings' : activePage === 'availableSessions' ? 'Available sessions' : activePage === 'createSession' ? 'Create session'
      : activePage === 'register' ? 'Create account' : activePage === 'verify' ? 'Verify school email' : activePage === 'student' ? 'Student school details' : activePage === 'signin' ? 'Sign in' : activePage === 'browse' ? 'Browse courses' : activePage === 'sessions' ? 'My Bookings' : activePage === 'teach' ? 'Become a tutor' : 'Find a tutor'
    document.title = `${activePage === 'assistant' ? 'Assistant' : title} | StudyCircle`
  }, [activePage, missingPage])

  useEffect(() => {
    if (activePage === 'signin' && auth.user) navigation.completeSignIn()
  }, [activePage, auth.user?.id])

  function hrefForPage(activePage) {
    return navigationHref({ ...navigation.state, activePage, profileId: '', signInReturnTo: ['signin', 'register', 'verify'].includes(navigation.state.activePage) ? navigation.state.signInReturnTo : navigationHref(navigation.state) })
  }

  function navigatePage(nextPage) {
    if (['signin', 'register', 'verify'].includes(nextPage)) { navigation.beginAccountAccess(nextPage); return }
    navigation.update({ activePage: nextPage, profileId: '' }, { push: nextPage !== activePage || Boolean(profileId), intent: 'top' })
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
        ) : activePage === 'assistant' ? (
          <p role="status">Opening Assistant...</p>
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
          <AvailableSessions key={auth.user?.id || 'guest'} view="tutors" auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} myBookingsHref={hrefForPage('myBookings')} onMyBookings={() => navigatePage('myBookings')} schoolStatusHref={hrefForPage('student')} onSchoolStatus={() => navigatePage('student')} />
        ) : activePage === 'sessions' ? (
          <MyBookings key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} />
        ) : activePage === 'browse' ? (
          <BrowseCourses key={auth.user?.id || 'guest'} auth={auth}
            signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn}
            headingRef={browseHeadingRef} />
        ) : (
          <BecomeTutor key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} schoolStatusHref={hrefForPage('student')} onSchoolStatus={() => navigatePage('student')} createSessionHref={hrefForPage('createSession')} onCreateSession={() => navigatePage('createSession')} />
        )}
      </main>
      <Assistant key={auth.user?.id || 'guest'} auth={auth} onSignIn={navigation.beginSignIn}
        legacyRoute={activePage === 'assistant'} onLegacyHandled={() => navigation.update({ activePage: 'tutors', profileId: '' })} />
    </div>
  )
}

export default App
