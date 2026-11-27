import { useEffect, useRef, useState } from 'react'
import { authClient } from '../services/authClient.js'
import AppLink from './AppLink.jsx'

export default function AccountSettings({ auth, signInHref, onSignIn, onDeleted }) {
  const [confirming, setConfirming] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const busy = useRef(false)
  useEffect(() => { active.current = true; return () => { active.current = false } }, [])
  async function submit(event) {
    event.preventDefault()
    if (busy.current || !password || !confirmed) return
    busy.current = true
    setPending(true); setError('')
    try {
      if (await authClient.deleteAccount(auth.user.id, password, confirmed)) onDeleted()
    } catch (error) {
      if (active.current) setError(error.message)
    } finally {
      busy.current = false
      if (active.current) { setPassword(''); setPending(false) }
    }
  }
  if (!auth.user) return <section className="student-account-card"><h1>Account Settings</h1><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in...' : 'Sign in to manage your account.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</section>
  return <section className="student-account-card" aria-labelledby="settings-title">
    <h1 id="settings-title">Account Settings</h1>
    <h2>Delete account</h2><p>Permanently remove your StudyCircle account. This cannot be undone.</p>
    {!confirming ? <button className="application-danger" onClick={() => setConfirming(true)}>Delete account</button> : <form onSubmit={submit} aria-busy={pending}>
      <p>Your profile, school membership, tutor applications, sessions, booking history, attendance, and ratings will be removed. Seats in sessions you booked will be freed.</p>
      <p>Your upcoming hosted sessions will be cancelled. Their confirmed students will be sent individual cancellation emails. All bookings for your hosted sessions will be removed from those students' histories, including past bookings.</p>
      <p>You will be signed out, and sign-in on other devices will stop working.</p>
      <div className="student-field"><label htmlFor="delete-password">Current password</label><input id="delete-password" type="password" autoComplete="current-password" required value={password} disabled={pending} onChange={(event) => setPassword(event.target.value)} /></div>
      <label><input type="checkbox" checked={confirmed} disabled={pending} onChange={(event) => setConfirmed(event.target.checked)} /> I understand and want to permanently delete my account.</label>
      {error && <p role="alert">{error}</p>}
      <div className="application-actions"><button type="button" className="application-secondary" disabled={pending} onClick={() => { setConfirming(false); setPassword(''); setConfirmed(false); setError('') }}>Keep account</button><button type="submit" className="application-danger" disabled={pending || !password || !confirmed}>{pending ? 'Deleting account...' : 'Permanently delete account'}</button></div>
    </form>}
  </section>
}
