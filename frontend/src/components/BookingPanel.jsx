import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import subjectArtwork from '../assets/subjects.webp'
import { filterOptions, languages, universities } from '../data/filterOptions.js'
import { defaultTutorFilters, sessionMatchesFilters } from '../utils/tutorFilters.js'
import { findActiveRequest, formatSessionDetails, getSessionRequestIssue } from '../utils/bookingPreview.js'
import { TutorApproval, TutorRating } from './TutorTrust.jsx'
import { hasSubjectApproval } from '../utils/tutorTrust.js'
import SessionDetails from './SessionDetails.jsx'
import AppLink from './AppLink.jsx'
import BookingTopicSelector from './BookingTopicSelector.jsx'
import BookingLearningFocus from './BookingLearningFocus.jsx'
import { getTopicSelectionIssue, normalizeTopicSelection } from '../utils/bookingTopics.js'
import { loadBookingDraft, saveBookingDraft } from '../utils/bookingDraft.js'
import './Booking.css'

export default function BookingPanel({ tutor, course, initialSection, matchingSessionIds, timeZone, timeZoneLabel, now, requests, onCreateRequest, onClose, onViewMySessions, onBrowseCourses, draftKey, initialScroll = 0, onPanelScroll, onSectionChange, profileUrl, signInHref, onSignIn, signedIn }) {
  const [draft] = useState(() => loadBookingDraft(draftKey, tutor, initialSection, requests))
  const [section, setSection] = useState(draft.section)
  const [selectedSessionId, setSelectedSessionId] = useState(draft.selectedSessionId)
  const [showAllTimes, setShowAllTimes] = useState(draft.showAllTimes)
  const [note, setNote] = useState(draft.note)
  const [topicSelection, setTopicSelection] = useState(draft.topicSelection)
  const [error, setError] = useState(draft.error)
  const [errorCode, setErrorCode] = useState(draft.error ? 'unavailable' : '')
  const [sentRequestId, setSentRequestId] = useState(draft.sentRequestId)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [unavailableTimes, setUnavailableTimes] = useState([])
  const [copyStatus, setCopyStatus] = useState('')
  const [showCopyLink, setShowCopyLink] = useState(false)
  const submittingRef = useRef(false)
  const abortRef = useRef(null)
  const restoredScrollRef = useRef(false)
  const previousSectionRef = useRef(section)
  const initialScrollRef = useRef(initialScroll)
  const errorRef = useRef(null)
  const topicFieldsRef = useRef(null)
  const dialogRef = useRef(null)
  const titleRef = useRef(null)
  const bodyRef = useRef(null)
  const restoreFocusRef = useRef(true)
  const titleId = useId()
  const noteId = useId()
  const noteHintId = useId()
  const previewId = useId()
  const approvalNoticeId = useId()
  const canRequest = hasSubjectApproval(tutor, course.id)
  const sentRequest = requests.find((request) => request.id === sentRequestId)
  const isBrowsing = section === 'profile' || section === 'sessions'
  const selectedSession = tutor.sessions.find((session) => session.id === selectedSessionId)
  const availableSessions = canRequest ? tutor.sessions.filter((session) => !unavailableTimes.includes(session.startsAt) && sessionMatchesFilters(session, defaultTutorFilters, { timeZone, now })) : []
  const sessions = !showAllTimes && matchingSessionIds
    ? availableSessions.filter((session) => matchingSessionIds.includes(session.id)) : availableSessions
  const affiliation = universities.find((school) => school.id === tutor.universityId)?.name || 'Independent tutor'
  const titles = { profile: `Meet ${tutor.name.split(' ')[0]}`, sessions: canRequest ? 'Choose a session' : 'Sessions unavailable', review: 'Review your request', sent: 'Request saved' }

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    const opener = document.activeElement
    const { scrollX, scrollY } = window
    const body = document.body
    const previous = { position: body.style.position, top: body.style.top, width: body.style.width, overflow: body.style.overflow }
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    body.style.overflow = 'hidden'
    dialog.showModal()
    bodyRef.current.scrollTop = initialScrollRef.current
    const restoreFrame = requestAnimationFrame(() => { bodyRef.current.scrollTop = initialScrollRef.current })
    return () => {
      cancelAnimationFrame(restoreFrame)
      dialog.close()
      Object.assign(body.style, previous)
      window.scrollTo(scrollX, scrollY)
      if (restoreFocusRef.current && opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  useLayoutEffect(() => {
    if (!restoredScrollRef.current) {
      bodyRef.current.scrollTop = initialScrollRef.current
      restoredScrollRef.current = true
    } else if (previousSectionRef.current !== section) bodyRef.current.scrollTop = 0
    previousSectionRef.current = section
    titleRef.current?.focus({ preventScroll: true })
  }, [section])

  useLayoutEffect(() => {
    saveBookingDraft(draftKey, { tutorId: tutor.id, section, selectedSessionId, selectedStartsAt: selectedSession?.startsAt || '', note, topicSelection, showAllTimes, sentRequestId })
  }, [draftKey, tutor.id, section, selectedSessionId, selectedSession?.startsAt, note, topicSelection, showAllTimes, sentRequestId])

  useEffect(() => () => abortRef.current?.abort('unmount'), [])

  useEffect(() => {
    if (!error) return
    errorRef.current?.focus({ preventScroll: true })
    errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  function changeSection(nextSection) {
    if (submittingRef.current) return
    setError('')
    setErrorCode('')
    setSection(nextSection)
    onSectionChange?.(nextSection)
  }

  function chooseAnotherTime() {
    if (selectedSession && errorCode === 'unavailable') setUnavailableTimes((current) => [...new Set([...current, selectedSession.startsAt])])
    setSelectedSessionId('')
    changeSection('sessions')
  }

  async function copyProfileLink() {
    setCopyStatus('')
    try {
      if (!navigator.clipboard?.writeText) throw Error('Clipboard unavailable')
      await navigator.clipboard.writeText(profileUrl)
      setShowCopyLink(false)
      setCopyStatus('Profile link copied.')
    } catch {
      setShowCopyLink(true)
      setCopyStatus('Select and copy the profile link below.')
    }
  }

  function browseCourses() {
    restoreFocusRef.current = false
    onBrowseCourses()
  }

  function goToMySessions() {
    restoreFocusRef.current = false
    onViewMySessions()
  }

  function reviewSession(event) {
    event.preventDefault()
    const issue = getSessionRequestIssue(tutor, selectedSession, requests, new Date())
    if (issue) { setError(issue.message); setErrorCode(issue.code) }
    else changeSection('review')
  }

  function updateTopicSelection(nextSelection) {
    if (submittingRef.current) return
    setTopicSelection(normalizeTopicSelection(course.id, nextSelection))
    if (errorCode === 'topics-required') { setError(''); setErrorCode('') }
  }

  function focusTopicChoices() {
    const field = topicFieldsRef.current
    const target = field?.querySelector('input[aria-invalid="true"]') || field?.querySelector('input[type="checkbox"]')
    target?.focus()
  }

  async function submitRequest(event) {
    event.preventDefault()
    if (submittingRef.current) return
    const issue = getSessionRequestIssue(tutor, selectedSession, requests, new Date())
    if (issue) { setError(issue.message); setErrorCode(issue.code); return }
    const topicIssue = getTopicSelectionIssue(course.id, topicSelection)
    if (topicIssue) { setError(topicIssue); setErrorCode('topics-required'); return }
    submittingRef.current = true
    setIsSubmitting(true)
    setError('')
    setErrorCode('')
    const controller = new AbortController()
    abortRef.current = controller
    let timeout
    try {
      const deadline = new Promise((_, reject) => {
        timeout = window.setTimeout(() => { controller.abort('timeout'); reject(new Error('timeout')) }, 20000)
      })
      const result = await Promise.race([onCreateRequest(tutor, selectedSession, note, { signal: controller.signal, learningFocus: topicSelection }), deadline])
      if (controller.signal.aborted || result?.aborted) return
      if (result?.error) {
        setError(result.error)
        setErrorCode(result.code || 'request-failed')
        if (result.code === 'unavailable') setUnavailableTimes((current) => [...current, selectedSession.startsAt])
      } else if (result?.booking) {
        setSentRequestId(result.booking.id)
        submittingRef.current = false
        changeSection('sent')
      } else throw new Error('No request record returned')
    } catch {
      if (controller.signal.aborted && controller.signal.reason !== 'timeout') return
      setError(controller.signal.reason === 'timeout'
        ? 'This is taking longer than expected. Please try again. Your details are still here.'
        : 'We couldn’t complete your request. Please try again. Your details are still here.')
      setErrorCode('request-failed')
    } finally {
      window.clearTimeout(timeout)
      submittingRef.current = false
      if (!controller.signal.aborted || controller.signal.reason === 'timeout') setIsSubmitting(false)
    }
  }

  function handleBackdropClick(event) {
    if (event.target !== event.currentTarget || isSubmitting) return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
  }

  const feedback = error && (
    <div className="booking-error" role="alert" ref={errorRef} tabIndex={-1}>
      <p>{error}</p>
      {errorCode === 'unavailable' && <button className="booking-text-button" type="button" onClick={chooseAnotherTime}>Choose another time</button>}
      {errorCode === 'topics-required' && <button className="booking-text-button" type="button" onClick={focusTopicChoices}>Review topic choices</button>}
      {errorCode === 'duplicate' && <button className="booking-text-button" type="button" onClick={goToMySessions}>View My sessions</button>}
    </div>
  )

  return (
    <dialog className="booking-panel" ref={dialogRef} aria-labelledby={titleId} aria-describedby={previewId} onCancel={(event) => { event.preventDefault(); if (!isSubmitting) onClose() }} onClick={handleBackdropClick}>
      <header className="booking-panel-header">
        <div>
          <span className="booking-eyebrow">{section === 'sent' ? 'Pending tutor acceptance' : 'Learn together'}</span>
          <h2 id={titleId} ref={titleRef} tabIndex={-1}>{titles[section]}</h2>
        </div>
        <div className="booking-header-actions">
          {profileUrl && <button className="booking-close" type="button" aria-label="Copy profile link" title="Copy profile link" onClick={copyProfileLink}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m10 13 4-4m-6 7-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 10 4-4a4 4 0 0 0-6-6l-1 1" /></svg>
          </button>}
        <button className="booking-close" disabled={isSubmitting} type="button" aria-label="Close tutor panel" onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
        </div>
      </header>

      <div className="booking-panel-body" ref={bodyRef} onScroll={(event) => onPanelScroll?.(event.currentTarget.scrollTop)}>
        <p className="booking-preview-notice" id={previewId}><strong>Booking preview.</strong> No requests are sent to tutors. {!signedIn && onSignIn && <><AppLink className="booking-sign-in-link" href={signInHref} onNavigate={() => { restoreFocusRef.current = false; onSignIn() }}>Sign in to your account</AppLink> without losing this draft.</>}</p>
        <p className={showCopyLink ? 'booking-hint' : 'visually-hidden'} role="status">{copyStatus}</p>
        {showCopyLink && <input className="booking-share-link" aria-label="Profile link" readOnly value={profileUrl} onFocus={(event) => event.currentTarget.select()} />}
        {isBrowsing ? (
          <>
            {section === 'profile' && <div className="booking-profile-cover" aria-hidden="true" style={{ backgroundImage: `linear-gradient(0deg, #171c3a55, transparent), url("${subjectArtwork}")`, backgroundPosition: `center, ${(course.artIndex % 3) * 50}% ${course.artIndex < 3 ? 20 : 80}%` }} />}
            <div className={`booking-tutor-identity${section === 'sessions' ? ' is-compact' : ''}`}>
              <span className="booking-avatar" aria-hidden="true">{tutor.initials}</span>
              <div>
                <div className="tutor-name-row"><h3>{tutor.name}</h3>{canRequest && <TutorApproval tutorName={tutor.name} courseName={course.name} />}</div>
                <p>{tutor.role}</p>
                <p>{affiliation}</p>
              </div>
            </div>
            <div className="booking-course-row"><strong>{course.name}</strong><span className="booking-free">Free tutoring</span></div>
            <p className="booking-rating"><TutorRating tutor={tutor} /></p>
            {!canRequest && (
              <div className="booking-approval-notice" id={approvalNoticeId}>
                <strong>Not approved for {course.name}</strong>
                <p>Session requests are unavailable until subject approval. You can still explore this profile.</p>
              </div>
            )}
            <nav className="booking-section-switch" aria-label="Tutor details">
              <button type="button" aria-pressed={section === 'profile'} onClick={() => changeSection('profile')}>Overview</button>
              <button type="button" aria-pressed={section === 'sessions'} disabled={!canRequest} aria-describedby={!canRequest ? approvalNoticeId : undefined} onClick={() => changeSection('sessions')}>Sessions</button>
            </nav>
          </>
        ) : section === 'review' ? (
          <ol className="booking-progress" aria-label="Request progress"><li>1. Choose time</li><li aria-current="step">2. Review</li><li>3. Requested</li></ol>
        ) : null}

        {section === 'profile' && (
          <div className="booking-overview">
            <section><h3>A little about my teaching</h3><p>{tutor.bio}</p></section>
            <section><h3>What we can work on</h3><ul className="booking-topic-list">{tutor.topics.map((topic) => <li key={topic}>{topic}</li>)}</ul></section>
            <dl className="booking-details">
              <div><dt>Support</dt><dd>{tutor.levels.map((level) => filterOptions.level.find((option) => option.value === level)?.label).join(' · ')}</dd></div>
              <div><dt>Languages</dt><dd>{tutor.languages.map((language) => languages.find((option) => option.value === language)?.label).join(' · ')}</dd></div>
              <div><dt>Approval</dt><dd>{canRequest ? 'Approved to tutor this subject' : 'Not approved to tutor this subject'}</dd></div>
            </dl>
            <details className="booking-approval-explainer">
              <summary>What does subject approval mean?</summary>
              <p>Subject approval means StudyCircle has approved a tutor to teach the course shown on this profile: {course.name}. Ratings show learner feedback separately, together with the number of reviews.</p>
              <p>Profiles, approvals, and review counts shown here are examples for this preview.</p>
            </details>
          </div>
        )}

        {section === 'sessions' && canRequest && (
          <section className="booking-availability" aria-labelledby="booking-availability-title">
            <div className="booking-section-heading"><h3 id="booking-availability-title">{matchingSessionIds && !showAllTimes ? 'Times matching your filters' : 'Available times'}</h3>{matchingSessionIds && !showAllTimes && <button className="booking-text-button" type="button" onClick={() => { setShowAllTimes(true); setSelectedSessionId(''); setError('') }}>Show all times</button>}</div>
            <p className="booking-hint">{timeZoneLabel} · {timeZone}</p>
            <p className="booking-hint">Choose a time to request. Your tutor will need to accept it.</p>
            {sessions.length > 0 ? (
              <fieldset className="booking-slot-list">
                <legend className="visually-hidden">Choose a session with {tutor.name}</legend>
                {sessions.map((session) => {
                  const details = formatSessionDetails(session, timeZone)
                  const existing = findActiveRequest(requests, tutor.id, session, now)
                  return (
                    <label className={`booking-slot${existing ? ' is-requested' : ''}`} key={session.id}>
                      <input type="radio" name="booking-session" value={session.id} checked={selectedSessionId === session.id} disabled={Boolean(existing)} onChange={() => { setSelectedSessionId(session.id); setError('') }} />
                      <span><strong>{details.date}</strong><span>{details.time}</span><span>{session.duration} minutes · {session.format}{session.format === 'Group' ? ` · ${session.availableSeats} ${session.availableSeats === 1 ? 'seat' : 'seats'} available` : ''}</span>{existing && <span className="booking-existing-request">{existing.status === 'confirmed' ? 'Already confirmed' : 'Request pending'} · See My sessions</span>}</span>
                    </label>
                  )
                })}
              </fieldset>
            ) : <div className="booking-empty"><h3>No available times here yet.</h3><p>{matchingSessionIds && !showAllTimes ? 'Try showing all of this tutor’s times.' : 'This tutor has no upcoming sessions. You can browse other tutors for this course.'}</p></div>}
            {feedback}
          </section>
        )}

        {section === 'sessions' && !canRequest && <p className="booking-hint">Choose Browse courses to explore other subjects and tutors.</p>}

        {section === 'review' && canRequest && selectedSession && (
          <form id="session-request-form" className="booking-review" noValidate aria-busy={isSubmitting} onSubmit={submitRequest}>
            <div className="booking-review-tutor"><span className="booking-avatar" aria-hidden="true">{tutor.initials}</span><div><h3>{course.name}</h3><p>With {tutor.name}</p></div></div>
            <SessionDetails session={selectedSession} timeZone={timeZone} timeZoneLabel={timeZoneLabel} />
            <BookingTopicSelector tutor={tutor} course={course} value={topicSelection} onChange={updateTopicSelection} disabled={isSubmitting} error={errorCode === 'topics-required' ? error : ''} controlsRef={topicFieldsRef} />
            <div className="booking-note-field">
              <label htmlFor={noteId}>Anything else you’d like your tutor to know? <span>(optional)</span></label>
              <textarea disabled={isSubmitting} id={noteId} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={4} aria-describedby={noteHintId} placeholder="Where are you stuck, and what would you like to understand by the end?" />
              <p className="booking-hint" id={noteHintId}>A little context helps your tutor prepare. <span>{note.length}/500</span></p>
            </div>
            <div className="booking-acceptance-note"><strong>Your tutor needs to accept.</strong><p>This request will appear as pending in My sessions. If it isn’t accepted before the session starts, it expires. A pending request does not guarantee a place.</p></div>
            {feedback}
          </form>
        )}

        {isSubmitting && <p className="booking-submitting" role="status">Saving your request…</p>}

        {section === 'sent' && selectedSession && (
          <section className="booking-success">
            <span className="booking-success-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg></span>
            <span className="booking-status is-pending">Pending</span>
            <h3>Waiting for tutor acceptance</h3>
            <p>Your demo request with {tutor.name} is saved in My sessions. No tutor has been contacted.</p>
            <div className="booking-success-summary"><strong>{course.name}</strong><SessionDetails session={selectedSession} timeZone={timeZone} timeZoneLabel={timeZoneLabel} /></div>
            <BookingLearningFocus learningFocus={sentRequest?.learningFocus} note={sentRequest?.note} />
            <p className="booking-hint">You can withdraw your request at any time while it is pending.</p>
          </section>
        )}
      </div>

      <footer className="booking-panel-footer" key={section}>
        {!canRequest ? (
          <><button className="booking-text-button" type="button" onClick={onClose}>Close profile</button><button className="booking-primary" type="button" onClick={browseCourses}>Browse courses <span aria-hidden="true">→</span></button></>
        ) : section === 'profile' ? (
          <><span className="booking-hint">Find a time that works for you.</span><button className="booking-primary" type="button" onClick={() => changeSection('sessions')}>See sessions <span aria-hidden="true">→</span></button></>
        ) : section === 'sessions' ? (
          <><button className="booking-text-button" type="button" onClick={goToMySessions}>My sessions</button><button className="booking-primary" type="button" disabled={!selectedSession} onClick={reviewSession}>Review request <span aria-hidden="true">→</span></button></>
        ) : section === 'review' ? (
          <><button className="booking-text-button" type="button" disabled={isSubmitting} onClick={() => changeSection('sessions')}>Change time</button><button className="booking-primary" type="submit" form="session-request-form" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : errorCode === 'request-failed' ? 'Try again' : 'Request session'}</button></>
        ) : (
          <><button className="booking-text-button" type="button" onClick={onClose}>Keep browsing</button><button className="booking-primary" type="button" onClick={goToMySessions}>View My sessions</button></>
        )}
      </footer>
    </dialog>
  )
}