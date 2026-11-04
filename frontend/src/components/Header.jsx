import './Header.css'

const navigationItems = [
  { id: 'browse', label: 'Browse courses' },
  { id: 'tutors', label: 'Find a tutor' },
  { id: 'sessions', label: 'My sessions' },
  { id: 'teach', label: 'Become a tutor' },
]

function Header({ activePage, onNavigate }) {
  return (
    <header className="site-header">
      <div className="header-inner">
        <button
          className="brand"
          type="button"
          aria-label="StudyCircle home"
          onClick={() => onNavigate('tutors')}
        >
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="m3 9 9-4 9 4-9 4-9-4Z" />
              <path d="M7 11v5c3 2 7 2 10 0v-5M21 9v6" />
            </svg>
          </span>
          <span className="brand-wordmark">study<span>circle</span></span>
        </button>

        <nav className="main-navigation" aria-label="Main navigation">
          {navigationItems.map((item) => (
            <button
              key={item.id}
              className="navigation-link"
              type="button"
              aria-current={activePage === item.id ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <span className="profile-avatar" role="img" aria-label="Sam's initials">
          SB
        </span>
      </div>
    </header>
  )
}

export default Header
