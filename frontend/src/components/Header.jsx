import { useEffect, useId, useRef, useState } from 'react'
import AppLink from './AppLink.jsx'
import { accountName, accountInitials } from '../services/authClient.js'
import './Header.css'

const navigationItems = [
  { id: 'browse', label: 'Browse courses' },
  { id: 'tutors', label: 'Find a tutor' },
  { id: 'sessions', label: 'Booking preview' },
  { id: 'teach', label: 'Become a tutor' },
]

const mobileNavigationItems = [
  { id: 'browse', label: 'Courses' },
  { id: 'tutors', label: 'Find a tutor' },
  { id: 'sessions', label: 'Booking preview' },
]

function NavigationIcon({ page }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {page === 'browse' ? (
        <><path d="M12 5v15M3 4.5c3-.7 6-.4 9 1.5 3-1.9 6-2.2 9-1.5V19c-3-.7-6-.4-9 1.5-3-1.9-6-2.2-9-1.5V4.5Z" /></>
      ) : page === 'sessions' || page === 'mySessions' ? (
        <><rect x="4" y="5" width="16" height="16" rx="2" /><path d="M8 3v4m8-4v4M4 10h16m-11 5 2 2 4-4" /></>
      ) : (
        <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>
      )}
    </svg>
  )
}

function Header({ activePage, onNavigate, hrefForPage, motion, theme, auth }) {
  const accountNavigationItem = (item) => auth.user && item.id === 'sessions' ? { id: 'mySessions', label: 'My Sessions' } : item
  const [menuOpen, setMenuOpen] = useState(false)
  const name = accountName(auth.user)
  const menuId = useId()
  const themeId = useId()
  const themeHintId = useId()
  const motionId = useId()
  const motionHintId = useId()
  const motionHint = motion.preference === 'reduce' ? 'Subject pictures stay still.'
    : motion.systemReduced ? 'Your device setting keeps subject pictures still.' : 'Subject pictures move automatically.'
  const themeLabel = theme.resolved === 'dark' ? 'Dark' : 'Light'
  const themeHint = theme.preference === 'system' ? `Follows your device. Currently ${themeLabel.toLowerCase()}.` : `${themeLabel} appearance.`
  const menuRef = useRef(null)
  const menuTriggerRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return
    const mobileLayout = window.matchMedia('(max-width: 760px)')
    function handleOutsidePointer(event) {
      if (!menuRef.current?.contains(event.target)) setMenuOpen(false)
    }
    function handleEscape(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuTriggerRef.current?.focus()
      }
    }
    function handleLayoutChange() {
      if (!mobileLayout.matches) setMenuOpen(false)
    }
    document.addEventListener('pointerdown', handleOutsidePointer)
    document.addEventListener('keydown', handleEscape)
    mobileLayout.addEventListener('change', handleLayoutChange)
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer)
      document.removeEventListener('keydown', handleEscape)
      mobileLayout.removeEventListener('change', handleLayoutChange)
    }
  }, [menuOpen])

  function navigateTo(page) {
    setMenuOpen(false)
    onNavigate(page)
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <AppLink className="brand" href={hrefForPage('tutors')} data-focus-key="home" aria-label="StudyCircle home" onNavigate={() => navigateTo('tutors')}>
            <span className="brand-mark" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="m3 9 9-4 9 4-9 4-9-4Z" />
                <path d="M7 11v5c3 2 7 2 10 0v-5M21 9v6" />
              </svg>
            </span>
            <span className="brand-wordmark">study<span>circle</span></span>
          </AppLink>

          <nav className="main-navigation" aria-label="Main navigation">
            {navigationItems.map(accountNavigationItem).map((item) => (
              <AppLink key={item.id} className="navigation-link" href={hrefForPage(item.id)} data-focus-key={`nav-desktop-${item.id}`} aria-current={activePage === item.id ? 'page' : undefined} onNavigate={() => navigateTo(item.id)}>
                {item.label}
              </AppLink>
            ))}
            {auth.user && <AppLink className="navigation-link" href={hrefForPage('availableSessions')} aria-current={activePage === 'availableSessions' ? 'page' : undefined} onNavigate={() => navigateTo('availableSessions')}>Available sessions</AppLink>}
            {auth.user && <AppLink className="navigation-link" href={hrefForPage('myBookings')} aria-current={activePage === 'myBookings' ? 'page' : undefined} onNavigate={() => navigateTo('myBookings')}>My Bookings</AppLink>}
            {auth.user && <AppLink className="navigation-link" href={hrefForPage('createSession')} aria-current={activePage === 'createSession' ? 'page' : undefined} onNavigate={() => navigateTo('createSession')}>Create session</AppLink>}
          </nav>

          <div className="header-actions">
            {auth.user ? <AppLink className="profile-avatar" aria-label="Your student school details" href={hrefForPage('student')} onNavigate={() => navigateTo('student')}>{accountInitials(auth.user)}</AppLink>
              : activePage !== 'signin' && <AppLink className="header-sign-in" href={hrefForPage('signin')} data-focus-key="sign-in" onNavigate={() => navigateTo('signin')}>Sign in</AppLink>}
            {!auth.user && activePage !== 'register' && <AppLink className="header-sign-in header-create-account" href={hrefForPage('register')} onNavigate={() => navigateTo('register')}>Create account</AppLink>}
            <div className="mobile-header-menu" ref={menuRef} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false) }}>
              <button className="mobile-menu-trigger" ref={menuTriggerRef} type="button" aria-label="Site menu" title="Site menu" aria-expanded={menuOpen} aria-controls={menuId} onClick={() => setMenuOpen((open) => !open)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
                  <path d={menuOpen ? 'm6 6 12 12M18 6 6 18' : 'M5 6h14M5 12h14M5 18h14'} />
                </svg>
              </button>
              <div className="mobile-menu-panel" id={menuId} hidden={!menuOpen}>
                {auth.user && <section className="account-menu-section" aria-label="Your account">
                  <strong>{name}</strong><span>{auth.user.email}</span>
                  <AppLink className="mobile-menu-link" href={hrefForPage('student')} onNavigate={() => navigateTo('student')}>Student school details</AppLink>
                  <AppLink className="mobile-menu-link" href={hrefForPage('createSession')} aria-current={activePage === 'createSession' ? 'page' : undefined} onNavigate={() => navigateTo('createSession')}>Create session</AppLink>
                  <AppLink className="mobile-menu-link" href={hrefForPage('availableSessions')} aria-current={activePage === 'availableSessions' ? 'page' : undefined} onNavigate={() => navigateTo('availableSessions')}>Available sessions</AppLink>
                  <AppLink className="mobile-menu-link account-menu-bookings" href={hrefForPage('myBookings')} aria-current={activePage === 'myBookings' ? 'page' : undefined} onNavigate={() => navigateTo('myBookings')}>My Bookings</AppLink>
                  <AppLink className="mobile-menu-link account-menu-sessions" href={hrefForPage('mySessions')} aria-current={activePage === 'mySessions' ? 'page' : undefined} onNavigate={() => navigateTo('mySessions')}>My Sessions</AppLink>
                  <button type="button" className="account-menu-action" aria-disabled={auth.signingOut} onClick={async () => { if (auth.signingOut) return; if (await auth.signOut()) setMenuOpen(false) }}>{auth.signingOut ? 'Signing out…' : 'Sign out'}</button>
                  {auth.logoutError && <p className="account-menu-error" role="alert">{auth.logoutError}</p>}
                </section>}
                {!auth.user && <AppLink className="mobile-menu-link" href={hrefForPage('register')} onNavigate={() => navigateTo('register')}>Create a student account</AppLink>}
                <AppLink className="mobile-menu-link" href={hrefForPage('teach')} data-focus-key="nav-menu-teach" aria-current={activePage === 'teach' ? 'page' : undefined} onNavigate={() => navigateTo('teach')}>Become a tutor</AppLink>
                <section className="motion-preferences" aria-labelledby={motionId + '-heading'}>
                  <h2 id={motionId + '-heading'}>Preferences</h2>
                  <div className="theme-preference">
                    <label htmlFor={themeId}>Appearance</label>
                    <select id={themeId} value={theme.preference} onChange={(event) => theme.changePreference(event.target.value)} aria-describedby={themeHintId}>
                      <option value="system">Use device setting</option>
                      <option value="light">Light</option>
                      <option value="dark">Dark</option>
                    </select>
                    <p id={themeHintId} className="motion-preference-hint" role="status">{themeHint} {theme.storageAvailable ? 'Saved on this browser.' : 'Saving is unavailable. This choice lasts until you refresh.'}</p>
                  </div>
                  <label htmlFor={motionId}>Motion</label>
                  <select id={motionId} value={motion.preference} onChange={(event) => motion.changePreference(event.target.value)} aria-describedby={motionHintId}>
                    <option value="system">Use device setting</option>
                    <option value="reduce">Reduce motion</option>
                  </select>
                  <p id={motionHintId} className="motion-preference-hint" role="status">{motionHint} {motion.storageAvailable ? 'Changes are saved on this browser.' : 'Your choice applies until you refresh this page.'}</p>
                </section>
              </div>
            </div>
          </div>
        </div>
      </header>

      <nav className="mobile-bottom-navigation" aria-label="Mobile navigation">
        {mobileNavigationItems.map(accountNavigationItem).map((item) => (
          <AppLink className="mobile-navigation-link" key={item.id} href={hrefForPage(item.id)} data-focus-key={`nav-mobile-${item.id}`} aria-current={activePage === item.id ? 'page' : undefined} onNavigate={() => navigateTo(item.id)}>
            <span className="mobile-navigation-icon"><NavigationIcon page={item.id} /></span>
            <span>{item.label}</span>
          </AppLink>
        ))}
      </nav>
    </>
  )
}

export default Header
