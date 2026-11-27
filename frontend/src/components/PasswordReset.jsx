import { studentApi } from '../services/studentApi.js'
import { useEffect, useRef, useState } from 'react'

export default function PasswordReset({ confirm = false }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const busy = useRef(false)
  const [credentials] = useState(() => {
    const query = new URLSearchParams(window.location.search)
    const value = { uid: query.get('uid') || '', token: query.get('token') || '' }
    return value
  })
  useEffect(() => { if (confirm) window.history.replaceState(window.history.state, '', window.location.pathname) }, [confirm])
  async function submit(event) {
    event.preventDefault()
    if (busy.current) return
    setError('')
    if (confirm && password !== repeat) { setError('Enter the same new password in both fields.'); return }
    busy.current = true; setPending(true)
    try {
      const data = confirm ? await studentApi.confirmPasswordReset({ ...credentials, password }) : await studentApi.requestPasswordReset(email)
      setMessage(data.detail); setPassword(''); setRepeat('')
    } catch (failure) { setError(failure instanceof TypeError ? 'Could not connect. Check your connection and try again.' : failure.message) }
    finally { busy.current = false; setPending(false) }
  }
  return <section className="student-account-card"><h1>{confirm ? 'Choose a new password' : 'Reset your password'}</h1>
    {message ? <p role="status">{message}</p> : <form onSubmit={submit} aria-busy={pending}>
      {confirm ? <><div className="student-field"><label htmlFor="new-password">New password</label><input id="new-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} disabled={pending} /></div><div className="student-field"><label htmlFor="repeat-password">Confirm new password</label><input id="repeat-password" type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} disabled={pending} /></div></> : <div className="student-field"><label htmlFor="reset-email">Account email</label><input id="reset-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} disabled={pending} /></div>}
      {error && <p role="alert">{error}</p>}
      <button className="application-primary" disabled={pending}>{pending ? 'Please wait...' : confirm ? 'Save new password' : 'Send reset link'}</button>
    </form>}
    <p><a href="/sign-in">Sign in</a> · <a href="/forgot-password">Request a new reset link</a></p>
  </section>
}
