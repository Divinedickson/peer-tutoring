import { useEffect, useId, useRef, useState } from 'react'
import SchoolSelector from './SchoolSelector.jsx'
import AppLink from './AppLink.jsx'
import { studentApi } from '../services/studentApi.js'
import { studentRegistrationPayload, studentYears, validateSchoolRequest, validateStudentAccount } from '../utils/studentAccount.js'
import { unlistedSchoolId } from '../utils/schoolSelection.js'
import './StudentAccount.css'

const empty = { first_name: '', last_name: '', email: '', university: '', unlisted_name: '', country: '', password: '', password_confirm: '', student_year: '', current_student_confirmed: false, age_18_or_older_confirmed: false }

export default function CreateAccount({ signInHref, onSignIn, headingRef }) {
  const id = useId()
  const [values, setValues] = useState(empty)
  const [catalog, setCatalog] = useState({ phase: 'loading', schools: [] })
  const [reload, setReload] = useState(0)
  const [stage, setStage] = useState('details')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState(null)
  const [requested, setRequested] = useState(null)
  const busyRef = useRef(false)
  const abortRef = useRef(null)
  const requestRef = useRef(null)
  const errorRef = useRef(null)

  useEffect(() => {
    const controller = new AbortController()
    studentApi.schools(controller.signal).then((schools) => { if (!controller.signal.aborted) setCatalog({ phase: 'ready', schools }) }).catch(async () => {
      if (controller.signal.aborted) return
      if (!import.meta.env.DEV) { setCatalog({ phase: 'unavailable', schools: [] }); return }
      try {
        const { default: rows } = await import('../data/schoolsPreview.json')
        if (!controller.signal.aborted) setCatalog({ phase: 'preview', schools: rows.map(([name, country, state], index) => ({ id: `preview-${index + 1}`, name, country, state, domains: [] })) })
      } catch { if (!controller.signal.aborted) setCatalog({ phase: 'unavailable', schools: [] }) }
    })
    return () => controller.abort()
  }, [reload])
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }) }, [stage])
  useEffect(() => { if (error) errorRef.current?.focus({ preventScroll: true }) }, [error])

  function change(key, value) { setValues((current) => ({ ...current, [key]: value })); setErrors((current) => ({ ...current, [key]: '', ...(key === 'university' ? { unlisted_name: '' } : {}) })); setError('') }
  const school = catalog.schools.find((item) => item.id === values.university)
  const missingSchool = values.university === unlistedSchoolId
  function fieldError(key) { return errors[key] && <p className="student-field-error" id={`${id}-${key}-error`}>{errors[key]}</p> }
  function props(key) { return { id: `${id}-${key}`, value: values[key], onChange: (event) => change(key, event.target.value), 'aria-invalid': Boolean(errors[key]) || undefined, 'aria-describedby': errors[key] ? `${id}-${key}-error` : undefined } }

  async function submit(event) {
    event.preventDefault()
    if (busyRef.current) return
    if (missingSchool) {
      const invalid = validateSchoolRequest(values)
      setErrors(invalid)
      if (Object.keys(invalid).length) { setError('Please check the highlighted school request fields.'); return }
      busyRef.current = true; setBusy(true); setError('')
      const payload = { name: values.unlisted_name.trim(), country: values.country.trim(), email: values.email.trim().toLowerCase() }
      const serialized = `school:${JSON.stringify(payload)}`
      if (requestRef.current?.payload !== serialized) requestRef.current = { payload: serialized, key: crypto.randomUUID() }
      const controller = new AbortController(); abortRef.current = controller
      try {
        await studentApi.requestSchool(payload, { signal: controller.signal, idempotencyKey: requestRef.current.key })
        if (!controller.signal.aborted) { setRequested(payload); setStage('school-requested'); requestRef.current = null }
      } catch (failure) {
        if (!controller.signal.aborted) { setError(failure.code === 'validation' ? failure.message : 'Your school request was not sent. Please try again later.'); setErrors({ ...failure.fields, unlisted_name: failure.fields?.name }) }
      } finally { busyRef.current = false; if (!controller.signal.aborted) setBusy(false) }
      return
    }
    const invalid = validateStudentAccount(values, catalog.schools, { preview: catalog.phase === 'preview' })
    setErrors(invalid)
    if (Object.keys(invalid).length) { setStage('details'); setError('Please check the highlighted fields.'); return }
    if (stage === 'details') { setStage('review'); setError(''); return }
    if (catalog.phase !== 'ready') { setError('The live school directory must be connected before an account can be created. No student verification has been granted.'); return }
    busyRef.current = true; setBusy(true); setError('')
    const payload = studentRegistrationPayload(values)
    const serialized = JSON.stringify(payload)
    if (requestRef.current?.payload !== serialized) requestRef.current = { payload: serialized, key: crypto.randomUUID() }
    const controller = new AbortController(); abortRef.current = controller
    try {
      const result = await studentApi.register(payload, { signal: controller.signal, idempotencyKey: requestRef.current.key })
      if (!controller.signal.aborted) { setCreated({ email: values.email.trim(), schoolName: school.name, sent: result.verification_email_sent }); setValues((current) => ({ ...current, password: '', password_confirm: '' })); requestRef.current = null; setShowPassword(false); setStage('email') }
    } catch (failure) {
      if (!controller.signal.aborted) { setError(failure.message); setErrors(failure.fields || {}); if (Object.keys(failure.fields || {}).length) setStage('details') }
    } finally { busyRef.current = false; if (!controller.signal.aborted) setBusy(false) }
  }

  async function resend() {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setError('')
    const controller = new AbortController(); abortRef.current = controller
    try { await studentApi.resend(created.email, controller.signal); if (!controller.signal.aborted) setCreated((value) => ({ ...value, resent: true })) }
    catch (failure) { if (!controller.signal.aborted) setError(failure.message) }
    finally { busyRef.current = false; if (!controller.signal.aborted) setBusy(false) }
  }

  return <section className="student-account-page" aria-labelledby="page-title">
    <div className="student-account-intro"><span className="booking-eyebrow">A place to learn together</span><h1 id="page-title" ref={headingRef} tabIndex={-1}>{stage === 'school-requested' ? 'School request received' : stage === 'email' ? 'Check your school email' : stage === 'review' ? 'Check your details' : missingSchool ? 'Request your school' : 'Create your student account'}</h1><p>{stage === 'email' ? 'Confirm your school email to finish setting up your student account.' : missingSchool || stage === 'school-requested' ? 'Tell us about a school missing from the directory.' : 'For currently enrolled students aged 18 and over. Peer tutoring is free.'}</p></div>
    <div className="student-account-card">
      {error && <div className="student-account-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
      {stage === 'school-requested' ? <div className="student-confirmation"><span className="student-status-label">School review pending</span><h2>We received your school request</h2><p><strong>{requested.name}</strong> in {requested.country} has been sent for review. This did not create a student account or verify your school email.</p><p>Once your school and its student email domain are approved, return here to create your account.</p></div> : stage === 'email' ? <div className="student-confirmation">
        <span className="student-status-label">School verification pending</span><h2>{created.sent ? 'Your verification link is on its way' : 'Your account was created, but the email could not be sent'}</h2>
        <p>{created.sent ? <>We sent a link to <strong>{created.email}</strong>. Open it to confirm your email for <strong>{created.schoolName}</strong>.</> : <>Request a verification link for <strong>{created.email}</strong> below.</>}</p>
        <p>Your school becomes available in “My school” after verification. It cannot be changed from the filters or tutor application.</p>
        {created.resent && <p className="student-account-notice" role="status">If this email belongs to an unverified student account, a new verification link will be sent.</p>}
        <button className="application-secondary" type="button" disabled={busy || created.resent} onClick={resend}>{busy ? 'Requesting…' : 'Request another verification link'}</button>
        <AppLink className="application-primary" href={signInHref} onNavigate={onSignIn}>Continue to sign in</AppLink>
      </div> : <form noValidate onSubmit={submit} aria-label="Create a student account" aria-busy={busy}>
        {missingSchool ? <p className="student-status-label">Missing school request</p> : <ol className="student-form-progress" aria-label="Create account progress"><li aria-current={stage === 'details' ? 'step' : undefined}>1. Your details</li><li aria-current={stage === 'review' ? 'step' : undefined}>2. Review</li><li>3. Verify school email</li></ol>}
        {stage === 'details' ? <fieldset className="student-fields" disabled={busy}>
          <legend className="visually-hidden">Your student account details</legend>
          {!missingSchool && <div className="student-field-pair">{[['first_name', 'First name', 'given-name'], ['last_name', 'Last name', 'family-name']].map(([key, label, autocomplete]) => <div className="student-field" key={key}><label htmlFor={`${id}-${key}`}>{label}</label><input {...props(key)} autoComplete={autocomplete} maxLength={150} required />{fieldError(key)}</div>)}</div>}
          <div className="student-field"><SchoolSelector id={`${id}-university`} label="School or university" schools={catalog.schools} value={values.university} customName={values.unlisted_name} onChange={(value) => { change('university', value); if (value === unlistedSchoolId) setValues((current) => ({ ...current, password: '', password_confirm: '' })) }} onCustomChange={(name) => change('unlisted_name', name)} optional={false} requireCustom error={errors.university || errors.unlisted_name} hint="Search by school name or abbreviation. Choose an unlisted school to request its addition." />
            {catalog.phase === 'loading' && <p className="student-field-hint" role="status">Loading the school directory…</p>}
            {['preview', 'unavailable'].includes(catalog.phase) && <div className="student-account-notice" role="status"><p>{catalog.phase === 'preview' ? `School directory preview: search ${catalog.schools.length.toLocaleString()} universities. Account creation needs the approved live directory.` : 'The school directory is unavailable. Please try again.'}</p><button type="button" className="booking-text-button" onClick={() => { setCatalog({ phase: 'loading', schools: [] }); setReload((value) => value + 1) }}>Retry school directory</button></div>}
            {catalog.phase === 'ready' && !catalog.schools.length && <p className="student-field-hint">No schools are available for registration yet.</p>}
          </div>
          {missingSchool ? <div className="student-field"><label htmlFor={`${id}-country`}>School country</label><input {...props('country')} maxLength={80} required autoComplete="country-name" placeholder="For example, United States" />{fieldError('country')}</div> : <p className="student-field-hint">If your school is missing, choose “My school isn’t listed” in the search results to request its addition.</p>}
          <div className="student-field"><label htmlFor={`${id}-email`}>{missingSchool ? 'Email for follow-up' : 'School email address'}</label><input {...props('email')} type="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false} maxLength={254} required placeholder={missingSchool ? 'Where we can contact you' : 'Your school-issued email'} /><p className="student-field-hint">{missingSchool ? 'A school request does not create an account. You will need an approved school email when you register.' : 'You’ll use this address to sign in. Your email address is not shown on tutor cards.'}</p>{fieldError('email')}</div>
          {!missingSchool && <>
          <div className="student-field"><label htmlFor={`${id}-student_year`}>Year of study <span>Optional</span></label><select {...props('student_year')}><option value="">Choose your year</option>{studentYears.map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select><p className="student-field-hint">This can be reused if you apply to tutor.</p></div>
          <div className="student-field-pair">{[['password', 'Create a password'], ['password_confirm', 'Confirm your password']].map(([key, label]) => <div className="student-field" key={key}><label htmlFor={`${id}-${key}`}>{label}</label><input {...props(key)} type={showPassword ? 'text' : 'password'} autoComplete="new-password" minLength={8} required />{fieldError(key)}</div>)}</div>
          <div className="student-password-help"><span>Use at least 8 characters. Avoid a common password or one similar to your name or email.</span><button className="booking-text-button" type="button" aria-pressed={showPassword} onClick={() => setShowPassword((value) => !value)}>{showPassword ? 'Hide passwords' : 'Show passwords'}</button></div>
          {[[ 'current_student_confirmed', 'I am currently enrolled as a student at the selected school.' ], [ 'age_18_or_older_confirmed', 'I am 18 years old or older.' ]].map(([key, label]) => <div key={key}><label className="student-confirm-check"><input type="checkbox" checked={values[key]} onChange={(event) => change(key, event.target.checked)} required aria-describedby={errors[key] ? `${id}-${key}-error` : undefined} aria-invalid={Boolean(errors[key]) || undefined} /><span>{label}</span></label>{fieldError(key)}</div>)}
          </>}
        </fieldset> : <div className="student-review"><dl>{[['Name', `${values.first_name.trim()} ${values.last_name.trim()}`], ['School', school?.name], ['School email', values.email.trim()], ['Year of study', studentYears.find((year) => year.value === values.student_year)?.label || 'Not added'], ['Eligibility', 'Currently enrolled · 18 or older'], ['Password', 'Set; never shown here']].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><p className="student-account-notice">Your school will be linked to your student account after email verification. The school filter and tutor application will use that saved school.</p></div>}
        <div className="student-form-actions">{stage === 'review' && <button className="application-secondary" type="button" disabled={busy} onClick={() => setStage('details')}>Edit details</button>}<button className="application-primary" type="submit" disabled={busy || (!missingSchool && stage === 'review' && catalog.phase !== 'ready')}>{busy ? missingSchool ? 'Sending school request…' : 'Creating your account…' : missingSchool ? 'Request school addition' : stage === 'details' ? 'Review account' : 'Create student account'}</button></div>
        {stage === 'review' && catalog.phase !== 'ready' && <p className="student-field-hint">This is a form preview. Connect the live school directory before creating an account.</p>}
      </form>}
      <p className="student-account-switch">Already have an account? <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink></p>
    </div>
  </section>
}
