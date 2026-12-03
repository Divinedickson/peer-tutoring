import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import AppLink from './AppLink.jsx'
import { authClient } from '../services/authClient.js'
import { watchWorkspaceAccess } from '../services/workspaceAccess.js'
import { createTutorApplications } from '../services/tutorApplications.js'
import { formatLiveSessionTime } from '../utils/liveSessionTime.js'
import './BecomeTutor.css'
import './StudentAccount.css'
import './AvailableSessions.css'

const labels = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected' }

export default function BecomeTutor({ auth, signInHref, onSignIn, schoolStatusHref, onSchoolStatus, createSessionHref, onCreateSession }) {
  const userId = auth.user?.id
  const [applications] = useState(() => createTutorApplications(userId))
  const state = useSyncExternalStore(applications.subscribe, applications.getSnapshot)
  const id = useId()
  const heading = useRef(null)
  const feedback = useRef(null)
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const applied = new Set(state.applications.map((item) => item.course))
  const available = state.courses.filter((course) => !applied.has(course.id))

  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!userId) return
    applications.start()
    const stopWatching = watchWorkspaceAccess(applications, userId)
    return () => { stopWatching(); applications.stop() }
  }, [applications, userId])
  useEffect(() => { if (state.error) feedback.current?.focus() }, [state.error])

  function signInAgain() {
    if (authClient.getSnapshot().user?.id === userId) authClient.receiveAccountChange('signed-out')
    onSignIn()
  }
  function fieldProps(field) {
    return { id: `${id}-${field}`, value: state.draft[field], onChange: (event) => applications.change(field, event.target.value),
      'aria-invalid': Boolean(state.error?.fields?.[field]), 'aria-describedby': state.error?.fields?.[field] ? `${id}-${field}-error` : undefined }
  }
  function fieldError(field) {
    return state.error?.fields?.[field] && <p id={`${id}-${field}-error`} className="student-field-error">{state.error.fields[field]}</p>
  }

  return <section className="student-account-page" aria-labelledby="page-title">
    <div className="application-introduction"><span className="application-eyebrow">Become a tutor</span><h1 id="page-title" ref={heading} tabIndex={-1}>Apply to tutor a course</h1><p>Choose a shared course or a course at your university and describe your experience for an admin reviewer. Approval applies to that course.</p></div>
    {!userId ? <div className="student-account-card student-confirmation"><p role="status">{auth.phase === 'checking' ? 'Checking your sign-in...' : 'Sign in with your verified student account to apply.'}</p>{auth.phase !== 'checking' && <AppLink href={signInHref} onNavigate={onSignIn}>Sign in</AppLink>}</div> : <>
      <div className="live-session-toolbar"><AppLink href={schoolStatusHref} onNavigate={onSchoolStatus}>View student school details</AppLink><button type="button" className="application-secondary" disabled={state.phase === 'loading' || state.submitting} onClick={applications.refresh}>Refresh applications</button></div>
      {state.lastSubmission && <div className="student-account-notice tutor-application-success" role="status" aria-atomic="true"><h2>Application submitted</h2><p>We’ll review your application and update its status here.</p></div>}
      {state.error && <div className="student-account-error" role="alert" tabIndex={-1} ref={feedback}><p>{state.error.message}</p>{Object.entries(state.error.fields || {}).map(([field, message]) => <p key={field}>{message}</p>)}{state.error.code === 'signin' && <AppLink href={signInHref} onNavigate={signInAgain}>Sign in again</AppLink>}{['permission', 'notfound'].includes(state.error.code) && <AppLink href={schoolStatusHref} onNavigate={onSchoolStatus}>Check your student school details</AppLink>}</div>}
      {state.phase === 'loading' && <p role="status">Loading your courses and applications...</p>}
      {state.phase === 'ready' && <>
        <div className="student-account-card">
          {!state.courses.length ? <p role="status">No active courses are available for your university. An admin must add courses before you can apply.</p> : !available.length ? <p role="status">You have already applied for all currently available courses. Check your application statuses below.</p> : <form noValidate onSubmit={(event) => { event.preventDefault(); applications.submit() }} aria-busy={state.submitting}>
            <h2>New course application</h2>
            <p>Your grades and explanation are self-reported; they are not independently verified academic proof.</p>
            <fieldset className="student-fields" disabled={state.submitting || state.error?.code === 'signin'}>
              <legend className="visually-hidden">Course application details</legend>
              <div className="student-field"><label htmlFor={`${id}-course`}>Course</label><select {...fieldProps('course')} required><option value="">Choose a course</option>{state.courses.map((course) => <option key={course.id} value={course.id} disabled={applied.has(course.id)}>{course.code} - {course.title} {course.university_name ? `(${course.university_name})` : ''}{applied.has(course.id) ? ' - Already applied' : ''}</option>)}</select>{fieldError('course')}</div>
              <div className="student-field"><label htmlFor={`${id}-grade`}>Grade earned</label><select {...fieldProps('grade')} required><option value="">Choose your grade</option>{['B+', 'A-', 'A', 'A+'].map((grade) => <option key={grade} value={grade}>{grade}</option>)}</select>{fieldError('grade')}</div>
              <div className="application-field"><label htmlFor={`${id}-supporting_explanation`}>Supporting explanation for the admin reviewer</label><textarea {...fieldProps('supporting_explanation')} rows={5} required placeholder="Identify the class you took and explain how its content matches this course and prepares you to help other students." />{fieldError('supporting_explanation')}</div>
            </fieldset>
            <button className="application-primary" type="submit" disabled={state.submitting || state.error?.code === 'signin'}>{state.submitting ? 'Submitting application...' : 'Submit application'}</button>
          </form>}
        </div>
        <h2>Your course applications</h2>
        {!state.applications.length && <p role="status">You have no course applications yet.</p>}
        <div className="tutor-application-list">{state.applications.map((application) => {
          const course = state.courses.find((item) => item.id === application.course)
          return <article key={application.id} className="student-account-card tutor-application-card">
            <header className="tutor-application-card-heading"><h3>{course ? `${course.code} - ${course.title}` : 'Course details unavailable'}</h3><span className="live-session-status" data-status={application.status}>{labels[application.status]}</span></header>
            <p className="tutor-application-details"><span>Grade earned: {application.grade}</span><span>Submitted <time dateTime={application.submitted_at}>{formatLiveSessionTime(application.submitted_at, timeZone)}</time> ({timeZone})</span></p>
            <p><strong>Your explanation:</strong> {application.supporting_explanation}</p>{application.review_note && <p><strong>Review note:</strong> {application.review_note}</p>}
            {application.reviewed_at && <p className="tutor-application-details"><span>Reviewed <time dateTime={application.reviewed_at}>{formatLiveSessionTime(application.reviewed_at, timeZone)}</time> ({timeZone})</span></p>}
            {application.status === 'approved' && <AppLink className="application-primary" href={createSessionHref} onNavigate={onCreateSession}>Create session</AppLink>}
          </article>
        })}</div>
        <p className="student-field-hint">An administrator reviews each application. Existing applications cannot be edited or resubmitted yet, including rejected applications.</p>
      </>}
    </>}
  </section>
}
