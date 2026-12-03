import PasswordReset from './components/PasswordReset.jsx'
import { useEffect, useRef, useState } from 'react'
import AccountSettings from './components/AccountSettings.jsx'
import Home from './components/Home.jsx'
import WorkspaceBar from './components/WorkspaceBar.jsx'
import Header from './components/Header.jsx'
import SiteFooter from './components/SiteFooter.jsx'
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
import { showWorkspace } from './services/workspaceAccess.js'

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
  const { activePage: routePage, profileId } = navigation.state
  const activePage = routePage === 'home' && auth.phase === 'authenticated' && auth.user ? 'tutors' : routePage
  const [accountDeleted, setAccountDeleted] = useState(false)
  const [workspace, setWorkspace] = useState(null)
  const tutorApproved = Boolean(auth.phase === 'authenticated' && auth.user && workspace?.userId === auth.user.id && workspace.approved)
  const browseHeadingRef = useRef(null)
  const signInHeadingRef = useRef(null)
  const missingPage = activePage === 'not-found' || Boolean(profileId)

  useEffect(() => {
    const title = activePage === 'settings' ? 'Account Settings' : activePage === 'home' ? 'Welcome' : activePage === 'tutoring' ? 'Upcoming sessions' : missingPage ? 'Page unavailable' : activePage === 'mySessions' ? 'My Sessions' : activePage === 'myBookings' ? 'My Bookings' : activePage === 'availableSessions' ? 'Available sessions' : activePage === 'createSession' ? 'Create session'
      : activePage === 'register' ? 'Create account' : activePage === 'verify' ? 'Verify school email' : activePage === 'student' ? 'Student school details' : activePage === 'signin' ? 'Sign in' : activePage === 'browse' ? 'Browse courses' : activePage === 'sessions' ? 'My Bookings' : activePage === 'teach' ? 'Become a tutor' : 'Find a tutor'
    document.title = `${activePage === 'assistant' ? 'Assistant' : title} | StudyCircle`
  }, [activePage, missingPage])

  useEffect(() => {
    if (activePage === 'signin' && auth.phase === 'authenticated' && auth.user) navigation.completeSignIn()
  }, [activePage, auth.phase, auth.user?.id])

  function hrefForPage(activePage) {
    return navigationHref({ ...navigation.state, activePage, profileId: '', signInReturnTo: ['signin', 'register', 'verify'].includes(navigation.state.activePage) ? navigation.state.signInReturnTo : navigationHref(navigation.state) })
  }

  function navigatePage(nextPage) {
    if (nextPage !== 'home') setAccountDeleted(false)
    if (['signin', 'register', 'verify'].includes(nextPage)) { navigation.beginAccountAccess(nextPage); return }
    navigation.update({ activePage: nextPage, profileId: '' }, { push: nextPage !== activePage || Boolean(profileId), intent: 'top' })
  }

  return (
    <div className="app-shell">
      <Header activePage={activePage} onNavigate={navigatePage} hrefForPage={hrefForPage} motion={motion} theme={theme} auth={auth} tutorApproved={tutorApproved} />
      {showWorkspace(auth, activePage) && <WorkspaceBar key={`workspace-${auth.user.id}`} userId={auth.user.id} activePage={activePage} hrefForPage={hrefForPage} onNavigate={navigatePage} onAccess={setWorkspace} />}
      <main className="main-content" id="main-content">
        {accountDeleted && !auth.user && activePage === 'home' && <p role="status">Your account has been deleted.</p>}
        {missingPage ? <MissingPage profile={Boolean(profileId)} hrefForPage={hrefForPage} onNavigate={navigatePage} /> : activePage === 'home' ? (
          auth.phase === 'checking' ? <p role="status">Checking your sign-in...</p> : <Home hrefForPage={hrefForPage} onNavigate={navigatePage} />
        ) : activePage === 'settings' ? (
          <AccountSettings key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} onDeleted={() => { setAccountDeleted(true); navigatePage('home') }} />
        ) : ['forgotPassword', 'resetPassword'].includes(activePage) ? (
          <PasswordReset key={activePage} confirm={activePage === 'resetPassword'} />
        ) : activePage === 'signin' ? (
          <SignIn auth={auth} headingRef={signInHeadingRef} registerHref={hrefForPage('register')} onRegister={() => navigatePage('register')} />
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
        ) : ['mySessions', 'tutoring'].includes(activePage) ? (
          <TutorSessions upcomingOnly={activePage === 'tutoring'} mySessionsHref={hrefForPage('mySessions')} onMySessions={() => navigatePage('mySessions')} key={auth.user?.id || 'guest'} auth={auth} signInHref={hrefForPage('signin')} onSignIn={navigation.beginSignIn} />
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
      <SiteFooter hrefForPage={hrefForPage} onNavigate={navigatePage} />
      <Assistant key={`assistant-${auth.user?.id || 'guest'}`} auth={auth} onSignIn={navigation.beginSignIn}
        legacyRoute={activePage === 'assistant'} onLegacyHandled={() => navigation.update({ activePage: 'tutors', profileId: '' })} />
    </div>
  )
}

export default App
