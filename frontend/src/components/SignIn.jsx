import { useEffect, useId, useRef, useState } from 'react'
import AppLink from './AppLink.jsx'
import './SignIn.css'

export default function SignIn({ auth, returnHref, onReturn, headingRef, registerHref, onRegister }) {
  const id = useId()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [error, setError] = useState('')
  const [fields, setFields] = useState({})
  const emailRef = useRef(null)
  const passwordRef = useRef(null)
  const errorRef = useRef(null)
  const submittingRef = useRef(false)
  const abortRef = useRef(null)

  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => { if (error) errorRef.current?.focus({ preventScroll: true }) }, [error])

  async function submit(event) {
    event.preventDefault()
    if (submittingRef.current || retrying) return
    const invalid = {}
    if (!email.trim()) invalid.email = 'Enter your email address.'
    else if (emailRef.current.validity.typeMismatch) invalid.email = 'Enter an email address in the format name@example.com.'
    if (!password) invalid.password = 'Enter your password.'
    setFields(invalid)
    setError('')
    if (Object.keys(invalid).length) {
      ;(invalid.email ? emailRef : passwordRef).current?.focus()
      return
    }
    submittingRef.current = true
    setBusy(true)
    const controller = new AbortController()
    abortRef.current = controller
    try { await auth.signIn(email, password, { signal: controller.signal }) }
    catch (failure) {
      if (controller.signal.aborted || failure.code === 'aborted') return
      setFields(failure.fields || {})
      setError(failure.message || 'We couldn’t sign you in. Please try again.')
      if (failure.code === 'credentials' || failure.fields?.password) { setPassword(''); setVisible(false) }
    } finally {
      if (!controller.signal.aborted) setBusy(false)
      submittingRef.current = false
    }
  }

  async function retrySavedSession() {
    if (submittingRef.current || retrying) return
    setRetrying(true)
    setError('')
    try { await auth.retry() } finally { setRetrying(false) }
  }

  return (
    <section className="sign-in-page" aria-labelledby="page-title">
      <div className="sign-in-layout">
        <div className="sign-in-introduction">
          <span className="sign-in-eyebrow">Your learning, together</span>
          <h2>Learn something.<br /> Help someone.</h2>
          <p>A tricky concept. A college lesson. A practical question. Pick up where you left off with a peer who can help.</p>
          <div className="sign-in-intro-footer"><span aria-hidden="true">↗</span><span>A little guidance goes a long way.</span></div>
        </div>
        <div className="sign-in-form-area">
          <span className="sign-in-caption">Good to see you again</span>
          <h1 id="page-title" ref={headingRef} tabIndex={-1}>Welcome back</h1>
          <p className="sign-in-description">Sign in to your StudyCircle account.</p>
          {auth.phase === 'checking' && <p className="sign-in-status" role="status">Checking your saved sign-in…</p>}
          {!error && auth.restoreError && <div className="sign-in-notice" role="status"><p>{auth.restoreError}</p><button type="button" disabled={busy || retrying} onClick={retrySavedSession}>{retrying ? 'Checking…' : 'Retry saved sign-in'}</button></div>}
          {error && <div className="sign-in-error" role="alert" ref={errorRef} tabIndex={-1}><strong>We couldn’t sign you in</strong><p>{error}</p></div>}
          <form noValidate onSubmit={submit} aria-busy={busy} aria-label="Sign in">
            <div className="sign-in-field">
              <label htmlFor={id + '-email'}>Email address</label>
              <input id={id + '-email'} ref={emailRef} name="email" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required value={email} onChange={(event) => { setEmail(event.target.value); setFields((current) => ({ ...current, email: '' })) }} disabled={busy || retrying} aria-invalid={Boolean(fields.email) || undefined} aria-describedby={fields.email ? id + '-email-error' : undefined} placeholder="you@example.com" />
              {fields.email && <p className="sign-in-field-error" id={id + '-email-error'}>{fields.email}</p>}
            </div>
            <div className="sign-in-field">
              <label htmlFor={id + '-password'}>Password</label>
              <div className="sign-in-password">
                <input id={id + '-password'} ref={passwordRef} name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(event) => { setPassword(event.target.value); setFields((current) => ({ ...current, password: '' })) }} disabled={busy || retrying} aria-invalid={Boolean(fields.password) || undefined} aria-describedby={fields.password ? id + '-password-error' : undefined} />
                <button type="button" disabled={busy || retrying} aria-label={visible ? 'Hide password' : 'Show password'} aria-pressed={visible} onClick={() => setVisible((current) => !current)}>{visible ? 'Hide' : 'Show'}</button>
              </div>
              {fields.password && <p className="sign-in-field-error" id={id + '-password-error'}>{fields.password}</p>}
            </div>
            <button className="sign-in-submit" type="submit" disabled={busy || retrying}>{busy ? 'Signing in…' : 'Sign in'}<span aria-hidden="true">→</span></button>
            <span className="visually-hidden" role="status">{busy ? 'Signing in. Please wait.' : ''}</span>
          </form>
          <p className="student-account-switch">New to StudyCircle? <AppLink href={registerHref} onNavigate={onRegister}>Create a student account</AppLink></p>
          <details className="sign-in-help"><summary>Having trouble signing in?</summary><p>Check your email address and password. If you recently created an account, verify your email before signing in.</p></details>
          <AppLink className="sign-in-return application-secondary" href={returnHref} onNavigate={onReturn}><span aria-hidden="true">←</span> Back to where you left off</AppLink>
        </div>
      </div>
    </section>
  )
}
