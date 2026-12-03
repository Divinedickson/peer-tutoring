import { useEffect, useId, useRef, useState } from 'react'
import AppLink from './AppLink.jsx'
import SessionConfirmationDetails from './SessionConfirmationDetails.jsx'
import { tutoringApi } from '../services/tutoringApi.js'
import { authClient } from '../services/authClient.js'
import { sessionPayload } from '../utils/sessionCreation.js'
import './StudentAccount.css'
import './CreateSession.css'

const empty = { course: '', topic: '', description: '', start_at: '', end_at: '', meeting_url: '', session_type: 'one_on_one' }

// App keys this page by account ID. Drafts/results never enter browser storage.
export default function CreateSession({ auth, signInHref, onSignIn }) {
  const userId = auth.user?.id
  const id = useId()
  const [values, setValues] = useState(empty)
  const [catalog, setCatalog] = useState({ phase: 'loading', courses: [] })
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(null)
  const busyRef = useRef(false)
  const submission = useRef(null)
  const heading = useRef(null)
  const feedback = useRef(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    tutoringApi.approvedCourses(userId, controller.signal).then((courses) => {
      if (!controller.signal.aborted) setCatalog({ phase: 'ready', courses })
    }).catch((failure) => {
      if (!controller.signal.aborted) { setCatalog({ phase: 'error', courses: [] }); setError(failure) }
    })
    return () => controller.abort()
  }, [userId, revision])
  useEffect(() => () => submission.current?.abort(), [])
  useEffect(() => {
    const field = Object.keys(error?.fields || {}).find((key) => Object.hasOwn(empty, key))
    if (field) document.getElementById(`${id}-${field}`)?.focus()
    else if (error || saved) feedback.current?.focus()
  }, [error, saved, id])

  function fieldProps(key) {
    return { id: `${id}-${key}`, name: key, value: values[key],
      onChange: (event) => setValues((current) => ({ ...current, [key]: event.target.value })),
      'aria-invalid': Boolean(error?.fields?.[key]) || undefined,
      'aria-describedby': error?.fields?.[key] ? `${id}-${key}-error` : undefined }
  }
  const fieldError = (key) => error?.fields?.[key] && <p className="student-field-error" role="alert" id={`${id}-${key}-error`}>{error.fields[key]}</p>

  function signInAgain() {
    // A rejected bearer may leave the cached identity visible. Clear it before
    // entering SignIn, whose existing navigation redirects signed-in accounts.
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }

  async function submit(event) {
    event.preventDefault()
    if (busyRef.current || saved || catalog.phase !== 'ready' || !userId) return
    const result = sessionPayload(values, catalog.courses)
    if (result.fields) { setError({ message: 'Check the highlighted fields.', fields: result.fields }); return }
    busyRef.current = true
    setBusy(true)
    setError(null)
    const controller = new AbortController()
    submission.current = controller
    try {
      const session = await tutoringApi.createSession(userId, result.payload, controller.signal)
      if (!controller.signal.aborted) setSaved(session)
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure)
    } finally {
      busyRef.current = false
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return <section className="student-account-page create-session" aria-labelledby="page-title">
    <div className="student-account-intro"><span className="booking-eyebrow">Your tutoring</span><h1 id="page-title" tabIndex={-1} ref={heading}>Create session</h1><p>Offer a session for a course you are approved to tutor. Choose a time that fits your schedule.</p></div>
    <div className="student-account-card">
      {!userId ? <div className="student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in…' : 'Sign in to create a tutoring session.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
        {error && !Object.keys(error.fields || {}).length && <div className="student-account-error" role="alert" tabIndex={-1} ref={feedback}><p>{error.message}</p>{error.code === 'signin' && <AppLink href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}</div>}
        {catalog.phase === 'loading' && <p role="status">Loading your approved courses…</p>}
        {catalog.phase === 'error' && <button className="application-secondary" type="button" onClick={() => { setError(null); setCatalog({ phase: 'loading', courses: [] }); setRevision((value) => value + 1) }}>Retry approved courses</button>}
        {catalog.phase === 'ready' && !catalog.courses.length && <p role="status">You have no approved courses available for session creation. An administrator must approve your application for an active course first.</p>}
        {saved ? <div className="student-confirmation" role="status" tabIndex={-1} ref={feedback}><p>Session created</p><SessionConfirmationDetails session={saved} timeZone={timeZone} /><p>Your session is scheduled.</p><p>Your session was saved. Find your tutoring history under My Sessions. Students can find bookable sessions under Available sessions.</p><button className="application-secondary" type="button" onClick={() => { setSaved(null); setValues(empty); setError(null) }}>Create another session</button></div>
          : catalog.phase === 'ready' && catalog.courses.length > 0 && <form onSubmit={submit} aria-label="Create tutoring session" aria-busy={busy}>
            <fieldset className="student-fields" disabled={busy}>
              <div className="student-field"><label htmlFor={`${id}-course`}>Approved course</label><select {...fieldProps('course')} required><option value="">Choose a course</option>{catalog.courses.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.title} {course.university_name ? `(${course.university_name})` : ''}</option>)}</select>{fieldError('course')}</div>
              <div className="student-field"><label htmlFor={`${id}-topic`}>Topic</label><input {...fieldProps('topic')} required maxLength={255} />{fieldError('topic')}</div>
              <div className="student-field"><label htmlFor={`${id}-description`}>Description <span>optional</span></label><textarea {...fieldProps('description')} rows={4} />{fieldError('description')}</div>
              <div className="student-field"><label htmlFor={`${id}-session_type`}>Session type</label><select {...fieldProps('session_type')}><option value="one_on_one">One-on-one — 1 seat</option><option value="group">Group — 4 seats</option></select>{fieldError('session_type')}</div>
              <p className="student-account-notice" id={`${id}-timezone`}>Times are in your browser timezone: <strong>{timeZone}</strong>. Sessions must start in the future and last 30–90 minutes, with a 15-minute gap from other commitments. Limits: 4 per day and 12 per Monday–Sunday week, counted in America/New_York.</p>
              <div className="student-field-pair">{[['start_at', 'Start'], ['end_at', 'End']].map(([key, label]) => <div className="student-field" key={key}><label htmlFor={`${id}-${key}`}>{label} ({timeZone})</label><input {...fieldProps(key)} type="datetime-local" required step="60" aria-describedby={[`${id}-timezone`, error?.fields?.[key] ? `${id}-${key}-error` : ''].filter(Boolean).join(' ')} />{fieldError(key)}</div>)}</div>
              <div className="student-field"><label htmlFor={`${id}-meeting_url`}>Google Meet URL</label><input {...fieldProps('meeting_url')} type="url" required maxLength={2048} aria-describedby={[`${id}-meeting-hint`, error?.fields?.meeting_url ? `${id}-meeting_url-error` : ''].filter(Boolean).join(' ')} /><p id={`${id}-meeting-hint`} className="student-field-hint">Supply an HTTPS meet.google.com meeting link. StudyCircle checks its format; it does not create or verify a Google meeting.</p>{fieldError('meeting_url')}</div>
            </fieldset>
            <button className="application-primary" type="submit" disabled={busy}>{busy ? 'Creating session…' : 'Create session'}</button>
          </form>}
      </>}
    </div>
  </section>
}
