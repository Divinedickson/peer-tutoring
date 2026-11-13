import AppLink from './AppLink.jsx'
import { ResendStudentEmail } from './VerifyStudentEmail.jsx'
import './StudentAccount.css'

export default function StudentStatus({ user, profile, hrefForPage, onNavigate }) {
  const link = (page, label) => <AppLink className="application-secondary" href={hrefForPage(page)} onNavigate={() => onNavigate(page)}>{label}</AppLink>
  return <section className="student-account-page" aria-labelledby="page-title"><div className="student-account-intro"><span className="booking-eyebrow">Your account</span><h1 id="page-title" tabIndex={-1}>Student school details</h1><p>Your saved school connects your account to your learning community.</p></div><div className="student-account-card student-confirmation">
    {!user ? <><p>Create a student account and confirm your school email to use “My school”.</p><div className="student-form-actions">{link('register', 'Create a student account')}{link('signin', 'Sign in')}</div></> : <>
      <span className="student-status-label">{profile.verified ? 'School email verified' : profile.phase === 'loading' ? 'Checking school details' : 'School verification not confirmed'}</span>
      <dl className="student-status-details"><div><dt>Student</dt><dd>{[user.first_name, user.last_name].filter(Boolean).join(' ')}</dd></div><div><dt>School</dt><dd>{profile.schoolName || 'Not available'}</dd></div></dl>
      <p role="status">{profile.verified ? 'Your school is saved on your account. It cannot be changed from filters or tutor applications. Email verification confirms access to the school mailbox; current enrollment is self-confirmed.' : profile.phase === 'missing' ? 'No student school is saved on this account. Existing accounts need a backend-supported enrollment step before “My school” can be used.' : profile.phase === 'unavailable' ? 'We could not load your school details. The school service may still need to be connected. No school verification is being assumed.' : profile.phase === 'loading' ? 'Checking with the account service…' : 'Confirm your school email using the link in your inbox, then refresh these details.'}</p>
      {profile.phase !== 'loading' && <button className="application-secondary" type="button" onClick={profile.refresh}>Refresh school details</button>}
      {profile.phase === 'pending' && <ResendStudentEmail initialEmail={user.email} />}
      {profile.verified && link('tutors', 'Find a tutor')}
    </>}
  </div></section>
}
