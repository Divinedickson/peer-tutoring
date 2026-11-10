import { useEffect, useId, useRef, useState } from 'react'
import { courses } from '../data/courses.js'
import { filterOptions, languages, universities } from '../data/filterOptions.js'
import subjectArtwork from '../assets/subjects.webp'
import AppLink from './AppLink.jsx'
import SchoolSelector from './SchoolSelector.jsx'
import { getSchoolName, restoreApplicationSchool, unlistedSchoolId } from '../utils/schoolSelection.js'
import './BecomeTutor.css'
import './StudentAccount.css'
import { studentYears } from '../utils/studentAccount.js'
import { accountName } from '../services/authClient.js'

const draftKey = 'studycircle.tutor-application-preview.v1'
const stages = ['Your subject', 'Your profile', 'Review']
const emptyValues = { courseId: '', customSubject: '', topics: '', levels: [], languages: [], name: '', school: '', schoolId: '', year: '', bio: '', experience: '' }
const years = studentYears

const limits = { customSubject: 80, topics: 180, name: 80, school: 100, bio: 600, experience: 800 }

function validate(values, stage) {
  const errors = {}
  if (stage === 0) {
    if (!values.courseId) errors.courseId = 'Choose a subject to teach.'
    if (values.courseId === 'other' && values.customSubject.trim().length < 3) errors.customSubject = 'Enter a subject with at least 3 characters.'
    if (!values.topics.split(',').some((topic) => topic.trim().length >= 2)) errors.topics = 'Add at least one topic you can help with.'
    if (!values.levels.length) errors.levels = 'Choose at least one learning level.'
    if (!values.languages.length) errors.languages = 'Choose at least one teaching language.'
  } else {
    if (values.schoolId === unlistedSchoolId && values.school.trim().length < 2) errors.school = 'Enter your school name, or choose No school selected.'
    if (values.name.trim().length < 2) errors.name = 'Enter the name you want students to see (at least 2 characters).'
    if (values.bio.trim().length < 40) errors.bio = 'Tell students about your teaching style in at least 40 characters.'
    if (values.experience.trim().length < 40) errors.experience = 'Describe your subject experience in at least 40 characters.'
  }
  return errors
}

function readDraft(storageKey = draftKey, identity = {}) {
  try {
    const stored = JSON.parse(window.sessionStorage.getItem(storageKey) || 'null')
    if (!stored || stored.version !== 1 || !stored.values || typeof stored.values !== 'object') return { values: emptyValues, stage: 0, storageAvailable: true }
    const values = { ...emptyValues }
    for (const [key, limit] of Object.entries(limits)) values[key] = typeof stored.values[key] === 'string' ? stored.values[key].slice(0, limit) : ''
    values.courseId = [...courses.map((course) => course.id), 'other'].includes(stored.values.courseId) ? stored.values.courseId : ''
    Object.assign(values, restoreApplicationSchool(stored.values.schoolId, values.school, universities))
    values.year = years.some((year) => year.value === stored.values.year) ? stored.values.year : ''
    for (const [key, options] of [['levels', filterOptions.level], ['languages', languages]]) {
      values[key] = Array.isArray(stored.values[key]) ? [...new Set(stored.values[key].filter((value) => value && options.some((option) => option.value === value)))] : []
    }
    let stage = Number.isInteger(stored.stage) ? Math.max(0, Math.min(3, stored.stage)) : 0
    if (stage > 0 && Object.keys(validate(values, 0)).length) stage = 0
    else if (stage > 1 && Object.keys(validate({ ...values, ...identity }, 1)).length) stage = 1
    return { values, stage, storageAvailable: true }
  } catch {
    return { values: emptyValues, stage: 0, storageAvailable: false }
  }
}

function Arrow({ back = false }) {
  return <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={back ? 'M16 10H4m5-5-5 5 5 5' : 'M4 10h12m-5-5 5 5-5 5'} /></svg>
}

function BecomeTutor({ tutorHref, onFindTutor, user, studentProfile, schoolStatusHref, onSchoolStatus }) {
  const storageKey = user ? `${draftKey}.student-${user.id}` : draftKey
  const [draft] = useState(() => readDraft(storageKey, user ? { name: accountName(user) } : {}))
  const [draftValues, setValues] = useState(draft.values)
  const values = user ? { ...draftValues, name: accountName(user), school: studentProfile.schoolName || '', schoolId: '', year: studentProfile.year || draftValues.year } : draftValues
  const [stage, setStage] = useState(draft.stage)
  const [storageAvailable, setStorageAvailable] = useState(draft.storageAvailable)
  const [errors, setErrors] = useState({})
  const [resetOpen, setResetOpen] = useState(false)
  const headingRef = useRef(null)
  const errorRef = useRef(null)
  const id = useId()
  const selectedCourse = courses.find((course) => course.id === values.courseId)
  const subjectName = values.courseId === 'other' ? values.customSubject.trim() : selectedCourse?.name
  const artIndex = selectedCourse?.artIndex ?? 0
  const levelLabels = filterOptions.level.filter((option) => values.levels.includes(option.value)).map((option) => option.label)
  const languageLabels = languages.filter((option) => values.languages.includes(option.value)).map((option) => option.label)
  const yearLabel = years.find((year) => year.value === values.year)?.label
  const initials = values.name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase() || 'YN'

  useEffect(() => {
    try {
      window.sessionStorage.setItem(storageKey, JSON.stringify({ version: 1, values: user ? { ...draftValues, name: '', school: '', schoolId: '' } : draftValues, stage }))
      setStorageAvailable(true)
    } catch { setStorageAvailable(false) }
  }, [draftValues, stage, storageKey])

  function change(key, value) {
    setValues((current) => ({ ...current, [key]: value }))
    setErrors((current) => { const next = { ...current }; delete next[key]; return next })
  }

  function changeSchool(schoolId) {
    setValues((current) => ({ ...current, schoolId, school: schoolId === unlistedSchoolId ? current.schoolId === unlistedSchoolId ? current.school : '' : getSchoolName(schoolId, '', universities) }))
    setErrors((current) => { const next = { ...current }; delete next.school; return next })
  }

  function toggle(key, value) {
    change(key, values[key].includes(value) ? values[key].filter((item) => item !== value) : [...values[key], value])
  }

  function goTo(nextStage) {
    setErrors({})
    setResetOpen(false)
    setStage(nextStage)
    requestAnimationFrame(() => {
      headingRef.current?.focus({ preventScroll: true })
      headingRef.current?.scrollIntoView({ block: 'start' })
    })
  }

  function continueApplication(event) {
    event.preventDefault()
    if (stage === 2 && user && !studentProfile.verified) { setErrors({ school: 'Confirm your school email before finishing your student tutor preview.' }); return }
    const nextErrors = stage < 2 ? validate(values, stage) : { ...validate(values, 0), ...validate(values, 1) }
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors)
      requestAnimationFrame(() => { errorRef.current?.focus(); errorRef.current?.scrollIntoView({ block: 'center' }) })
      return
    }
    goTo(stage + 1)
  }

  function focusField(key) {
    const target = key === 'school' ? document.getElementById(`${id}-school-custom`) || document.getElementById(`${id}-school`) : document.getElementById(`${id}-${key}`)
    const focusTarget = target?.querySelector('input') || target
    focusTarget?.focus()
  }

  function fieldProps(key) {
    return { id: `${id}-${key}`, 'aria-invalid': errors[key] ? true : undefined, 'aria-describedby': `${id}-${key}-hint${errors[key] ? ` ${id}-${key}-error` : ''}` }
  }

  function fieldError(key) {
    return errors[key] ? <span className="application-field-error" id={`${id}-${key}-error`}>{errors[key]}</span> : null
  }

  function choices(key, legend, hint, options) {
    return (
      <fieldset className="application-field application-choices" {...fieldProps(key)}>
        <legend>{legend} <span aria-hidden="true">*</span></legend>
        <p className="application-hint" id={`${id}-${key}-hint`}>{hint}</p>
        <div className="application-choice-list">
          {options.filter((option) => option.value).map((option) => (
            <label className="application-choice" key={option.value}>
              <input type="checkbox" checked={values[key].includes(option.value)} onChange={() => toggle(key, option.value)} />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {fieldError(key)}
      </fieldset>
    )
  }

  return (
    <section className="tutor-application" aria-labelledby="page-title">
      <div className="application-introduction">
        <span className="application-eyebrow">Become a tutor</span>
        <h1 id="page-title" tabIndex={-1}>What you know could{' '}<br />make someone's day.</h1>
        <p>Help a classmate work through a college subject, or guide someone through a practical skill. Start with one subject you know well.</p>
        <div className="application-intro-notes"><span>Free peer tutoring</span><span>Subject approval required</span><span>Lessons inside StudyCircle</span></div>
      </div>

      <div className="application-preview-notice"><span className="application-preview-label">Application preview</span><p>Try the application below. Your details stay in this tab; nothing is sent for review or published.</p></div>

      <div className="application-layout">
        <div className="application-form-card">
          <ol className="application-progress" aria-label="Application progress">
            {stages.map((label, index) => (
              <li key={label}>
                <button type="button" disabled={index >= stage} aria-current={index === Math.min(stage, 2) ? 'step' : undefined} onClick={() => goTo(index)}>
                  <span className="application-step-number" aria-hidden="true">{index < stage ? '✓' : index + 1}</span><span>{label}</span>
                </button>
              </li>
            ))}
          </ol>

          {stage === 3 ? (
            <div className="application-complete">
              <span className="application-complete-icon" aria-hidden="true">✓</span>
              <h2 className="application-stage-title" ref={headingRef} tabIndex={-1}>Your application preview is ready.</h2>
              <p>You've put together a profile for <strong>{subjectName}</strong>. You can return and edit it in this tab.</p>
              <div className="application-info"><strong>No application has been submitted.</strong><p>Your profile isn't published, and subject approval hasn't been granted. Real applications will need sign-in and review when that service is connected.</p></div>
              <div className="application-complete-actions">
                <button className="application-primary" type="button" onClick={() => goTo(2)}>Review my details</button>
                <AppLink className="application-secondary" href={tutorHref} onNavigate={onFindTutor}>Find a tutor <Arrow /></AppLink>
              </div>
            </div>
          ) : (
            <form className="application-form" noValidate onSubmit={continueApplication}>
              <div className="application-stage-heading">
                <span className="application-step-caption">Step {stage + 1} of 3</span>
                <h2 className="application-stage-title" ref={headingRef} tabIndex={-1}>{stage === 0 ? 'What would you like to teach?' : stage === 1 ? 'Help students get to know you.' : 'Give your application a look.'}</h2>
                <p>{stage === 0 ? 'Choose one subject for your first application. Approval applies to that subject.' : stage === 1 ? 'Let your personality and experience come through. Fields marked * are required.' : 'Check your public profile and the experience you would share for review.'}</p>
              </div>
              {Object.keys(errors).length > 0 && <div className="application-error-summary" ref={errorRef} tabIndex={-1} role="alert"><strong>A few details need your attention.</strong><ul>{Object.entries(errors).map(([key, message]) => <li key={key}><button type="button" onClick={() => focusField(key)}>{message}</button></li>)}</ul></div>}

              {stage === 0 ? (
                <>
                  <div className="application-field">
                    <label htmlFor={`${id}-courseId`}>Subject <span aria-hidden="true">*</span></label>
                    <select {...fieldProps('courseId')} value={values.courseId} onChange={(event) => change('courseId', event.target.value)} required>
                      <option value="">Choose a subject</option>
                      <optgroup label="College subjects">{courses.filter((course) => course.category === 'college').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}</optgroup>
                      <optgroup label="Practical skills">{courses.filter((course) => course.category === 'skills').map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}</optgroup>
                      <option value="other">Another subject</option>
                    </select>
                    <p className="application-hint" id={`${id}-courseId-hint`}>College lessons and practical skills are both welcome in this preview.</p>{fieldError('courseId')}
                  </div>
                  {values.courseId === 'other' && <div className="application-field"><label htmlFor={`${id}-customSubject`}>Subject name <span aria-hidden="true">*</span></label><input {...fieldProps('customSubject')} value={values.customSubject} onChange={(event) => change('customSubject', event.target.value)} maxLength={limits.customSubject} required placeholder="For example, Linear Algebra" /><p className="application-hint" id={`${id}-customSubject-hint`}>Use a clear subject name students can recognize.</p>{fieldError('customSubject')}</div>}
                  <div className="application-field"><label htmlFor={`${id}-topics`}>Topics you can help with <span aria-hidden="true">*</span></label><input {...fieldProps('topics')} value={values.topics} onChange={(event) => change('topics', event.target.value)} maxLength={limits.topics} required placeholder="For example, loops, functions, debugging" /><p className="application-hint" id={`${id}-topics-hint`}>Separate topics with commas. Be specific about what you can explain.</p>{fieldError('topics')}</div>
                  {choices('levels', 'Learning levels', 'Choose at least one level you feel confident supporting.', filterOptions.level)}
                  {choices('languages', 'Teaching languages', 'Choose at least one language you can comfortably teach in.', languages)}
                </>
              ) : stage === 1 ? (
                <>
                  {user ? <>
                    <div className="student-saved-identity"><strong>From your student account</strong><p>{values.name}</p><p>{studentProfile.schoolName || 'School details not available'}</p><p>{studentProfile.verified ? 'School email verified. Your school cannot be changed here.' : 'School email verification is required before completing this student tutor preview.'}</p><AppLink href={schoolStatusHref} onNavigate={onSchoolStatus}>View student school details</AppLink></div>
                    {studentProfile.year ? <p className="application-hint">Year of study: {yearLabel}. Saved on your student account.</p> : <div className="application-field"><label htmlFor={`${id}-year`}>Year of study (optional)</label><select id={`${id}-year`} value={values.year} onChange={(event) => change('year', event.target.value)}><option value="">Choose your year</option>{years.map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></div>}
                  </> : <>
                  <div className="application-field"><label htmlFor={`${id}-name`}>Display name <span aria-hidden="true">*</span></label><input {...fieldProps('name')} value={values.name} onChange={(event) => change('name', event.target.value)} maxLength={limits.name} autoComplete="name" required placeholder="Your name" /><p className="application-hint" id={`${id}-name-hint`}>This is the name students would see on your profile.</p>{fieldError('name')}</div>
                  <div className="application-field-pair">
                    <div className="application-field">
                      <SchoolSelector
                        id={`${id}-school`}
                        schools={universities}
                        value={values.schoolId}
                        customName={values.schoolId === unlistedSchoolId ? values.school : ''}
                        onChange={changeSchool}
                        onCustomChange={(name) => change('school', name)}
                        requireCustom
                        error={errors.school}
                        hint="Choose a sample school, or enter yours with the unlisted option. Leave unselected if this doesn't apply."
                      />
                    </div>
                    <div className="application-field"><label htmlFor={`${id}-year`}>Student year <span className="application-optional">Optional</span></label><select id={`${id}-year`} value={values.year} onChange={(event) => change('year', event.target.value)}><option value="">Choose if applicable</option>{years.map((year) => <option key={year.value} value={year.value}>{year.label}</option>)}</select></div>
                  </div>
                  </>}
                  <div className="application-field"><label htmlFor={`${id}-bio`}>Your teaching style <span aria-hidden="true">*</span></label><textarea {...fieldProps('bio')} value={values.bio} onChange={(event) => change('bio', event.target.value)} minLength={40} maxLength={limits.bio} rows={4} required placeholder="How would you help someone who feels stuck?" /><div className="application-field-caption"><p className="application-hint" id={`${id}-bio-hint`}>At least 40 characters. This would appear on your public profile.</p><span>{values.bio.length}/{limits.bio}</span></div>{fieldError('bio')}</div>
                  <div className="application-field"><label htmlFor={`${id}-experience`}>Your experience with this subject <span aria-hidden="true">*</span></label><textarea {...fieldProps('experience')} value={values.experience} onChange={(event) => change('experience', event.target.value)} minLength={40} maxLength={limits.experience} rows={4} required placeholder="Tell us what you've studied, practiced, or helped others understand." /><div className="application-field-caption"><p className="application-hint" id={`${id}-experience-hint`}>At least 40 characters. For application review, separate from your public bio. Don't include private records or student information.</p><span>{values.experience.length}/{limits.experience}</span></div>{fieldError('experience')}</div>
                </>
              ) : (
                <div className="application-review">
                  <section><div className="application-review-heading"><h3>Your subject</h3><button type="button" onClick={() => goTo(0)} aria-label="Edit subject details">Edit <Arrow /></button></div><dl><div><dt>Subject</dt><dd>{subjectName}</dd></div><div><dt>Topics</dt><dd>{values.topics}</dd></div><div><dt>Learning levels</dt><dd>{levelLabels.join(', ')}</dd></div><div><dt>Teaching languages</dt><dd>{languageLabels.join(', ')}</dd></div></dl></section>
                  <section><div className="application-review-heading"><h3>Your public profile</h3><button type="button" onClick={() => goTo(1)} aria-label="Edit profile details">Edit <Arrow /></button></div><dl><div><dt>Display name</dt><dd>{values.name}</dd></div><div><dt>School</dt><dd>{values.school.trim() || 'Not added'}</dd></div><div><dt>Student year</dt><dd>{yearLabel || 'Not added'}</dd></div><div><dt>Teaching style</dt><dd>{values.bio}</dd></div></dl></section>
                  <section><div className="application-review-heading"><h3>For application review</h3><button type="button" onClick={() => goTo(1)} aria-label="Edit subject experience">Edit <Arrow /></button></div><p className="application-experience">{values.experience}</p></section>
                  <div className="application-info"><strong>Approval is specific to each subject.</strong><p>Completing this preview won't add an approval check or publish your profile. A real application will need sign-in and a review of your subject knowledge.</p></div>
                </div>
              )}
              <div className="application-form-actions">
                {stage > 0 && <button className="application-secondary" type="button" onClick={() => goTo(stage - 1)}><Arrow back /> Back</button>}
                <button className="application-primary" type="submit" key={`continue-${stage}`}>{stage === 0 ? 'Continue to your profile' : stage === 1 ? 'Review application' : 'Finish preview'}<Arrow /></button>
              </div>
            </form>
          )}
          <div className="application-draft-footer"><span role="status">{storageAvailable ? 'Draft saved in this tab. You can come back to it.' : 'Draft saving is unavailable. Leaving or refreshing this page will lose your details.'}</span><button type="button" onClick={() => setResetOpen((open) => !open)} aria-expanded={resetOpen}>Start over</button>{resetOpen && <div className="application-reset-confirmation"><p>Clear the details in this preview and start again?</p><button type="button" onClick={() => { setValues({ ...emptyValues }); goTo(0) }}>Yes, clear my draft</button><button type="button" onClick={() => setResetOpen(false)}>Keep my draft</button></div>}</div>
        </div>

        <aside className="application-profile-preview" aria-labelledby={`${id}-preview-title`}>
          <div className="application-profile-heading"><h2 id={`${id}-preview-title`}>Your profile, taking shape</h2><p>This updates as you fill in your details.</p></div>
          <div className="application-sample-profile">
            <div className="application-profile-cover" role="presentation" style={{ backgroundImage: `url("${subjectArtwork}")`, backgroundPosition: `${(artIndex % 3) * 50}% ${artIndex < 3 ? 20 : 80}%` }}><span>Profile preview</span></div>
            <div className="application-profile-content"><span className="application-profile-initials" aria-hidden="true">{initials}</span><h3>{values.name.trim() || 'Your name'}</h3><p className="application-profile-school">{values.school.trim() || 'Your learning community'}{yearLabel ? ` · ${yearLabel}` : ''}</p><h4>{subjectName || 'The subject you love'}</h4><p className="application-profile-bio">{values.bio.trim() || 'Your approach to helping someone understand a tricky topic will appear here.'}</p>{values.topics.trim() && <div className="application-topic-tags">{[...new Set(values.topics.split(',').map((topic) => topic.trim()).filter(Boolean))].slice(0, 4).map((topic) => <span key={topic}>{topic}</span>)}</div>}<div className="application-profile-footer"><strong>Free tutoring</strong><span>Not published</span></div></div>
          </div>
          <div className="application-after-preview"><h3>What comes after your application?</h3><p>Your subject knowledge needs review before an approval check can appear. Once approved, you can offer times and accept student requests.</p><span>Availability and request management will follow in a later step.</span></div>
        </aside>
      </div>
    </section>
  )
}

export default BecomeTutor
