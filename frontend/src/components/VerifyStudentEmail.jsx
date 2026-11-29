import { useEffect, useId, useRef, useState } from 'react'
import AppLink from './AppLink.jsx'
import { studentApi } from '../services/studentApi.js'
import { clearStudentVerificationToken, getStudentVerificationToken } from '../utils/verificationToken.js'
import './StudentAccount.css'

export function ResendStudentEmail({ initialEmail = '' }) {
  const id = useId()
  const [email, setEmail] = useState(initialEmail)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const abortRef = useRef(null)
  const busyRef = useRef(false)
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => {
    if (!sent) return
    const timer = setTimeout(() => setSent(false), 60000)
    return () => clearTimeout(timer)
  }, [sent])
  async function submit(event) {
    event.preventDefault()
    if (busyRef.current || sent) return
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setMessage('Enter your school email address.'); return }
    busyRef.current = true; setBusy(true); setMessage('')
    const controller = new AbortController(); abortRef.current = controller
    try { await studentApi.resend(email, controller.signal); if (!controller.signal.aborted) { setSent(true); setMessage('If this address belongs to an unverified student account, a new verification link will be sent. Check your inbox and spam folder. You can use any unexpired link for this signup; confirming once makes all its links stop working.') } }
    catch (error) { if (!controller.signal.aborted) setMessage(error.message) }
    finally { busyRef.current = false; if (!controller.signal.aborted) setBusy(false) }
  }
  return <details className="student-resend"><summary>Need a new verification link?</summary><form onSubmit={submit} noValidate aria-label="Request a verification link"><div className="student-field"><label htmlFor={id}>School email address</label><input id={id} type="email" autoComplete="email" maxLength={254} required disabled={busy || sent} value={email} onChange={(event) => setEmail(event.target.value)} /></div><button className="application-secondary" disabled={busy || sent} type="submit">{busy ? 'Requesting…' : 'Request verification link'}</button>{message && <p className="student-account-notice" role="status">{message}</p>}</form></details>
}

export default function VerifyStudentEmail({ signInHref, onSignIn, onVerified }) {
  const [token] = useState(getStudentVerificationToken)
  const [phase, setPhase] = useState(token ? 'ready' : 'missing')
  const [error, setError] = useState('')
  const abortRef = useRef(null)
  const busyRef = useRef(false)
  const resultRef = useRef(null)
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => { if (phase === 'success' || error) resultRef.current?.focus() }, [phase, error])
  async function confirm() {
    if (busyRef.current || phase === 'success') return
    busyRef.current = true; setPhase('busy'); setError('')
    const controller = new AbortController(); abortRef.current = controller
    try {
      await studentApi.verify(token, controller.signal)
      if (!controller.signal.aborted) { clearStudentVerificationToken(); setPhase('success'); onVerified() }
    } catch (failure) { if (!controller.signal.aborted) { setError(failure.message); setPhase(failure.code === 'verification' ? 'invalid' : 'ready') } }
    finally { busyRef.current = false }
  }
  return <section className="student-account-page" aria-labelledby="page-title"><div className="student-account-intro"><span className="booking-eyebrow">Your student account</span><h1 id="page-title" tabIndex={-1}>Confirm your school email</h1><p>Link your school to your StudyCircle account.</p></div><div className="student-account-card student-confirmation">
    {phase === 'success' ? <><span className="student-status-label">School email verified</span><h2 ref={resultRef} tabIndex={-1}>You’re ready to sign in</h2><p>Your email address and school affiliation have been confirmed by the account service. Your school will appear in filters and tutor applications after you sign in.</p></> : <>
      {error && <p className="student-account-error" role="alert" ref={resultRef} tabIndex={-1}>{error}</p>}
      {phase === 'missing' ? <p>This verification link is incomplete. Open the complete link from your school email, or request another below. For your privacy, refreshing this page requires reopening the original email link.</p> : phase !== 'invalid' && <><p>Confirm to finish verifying the school email used for your student account.</p><button className="application-primary" type="button" disabled={phase === 'busy'} onClick={confirm}>{phase === 'busy' ? 'Confirming…' : 'Confirm school email'}</button></>}
      <ResendStudentEmail />
    </>}
    <AppLink className="application-secondary" href={signInHref} onNavigate={onSignIn}>Continue to sign in</AppLink>
  </div></section>
}
