import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getTutorReviewSummary } from '../utils/tutorTrust.js'
import './TutorTrust.css'

export function TutorApproval({ tutorName, courseName }) {
  const [explanationOpen, setExplanationOpen] = useState(false)
  const [portalTarget, setPortalTarget] = useState(null)
  const [position, setPosition] = useState({ left: 16, top: 16 })
  const badgeRef = useRef(null)
  const explanationRef = useRef(null)
  const hoverTimerRef = useRef(null)
  const explanationId = useId()

  useLayoutEffect(() => {
    // A dialog keeps its explanation in the same top-layer surface. Card
    // explanations escape the card's clipping without enlarging its layout.
    setPortalTarget(badgeRef.current.closest('dialog') || document.body)
    return () => window.clearTimeout(hoverTimerRef.current)
  }, [])

  useLayoutEffect(() => {
    if (!explanationOpen || !portalTarget) return
    function placeExplanation() {
      const anchor = badgeRef.current.getBoundingClientRect()
      const dialog = badgeRef.current.closest('dialog')
      const bounds = dialog?.getBoundingClientRect()
      const navigation = document.querySelector('.mobile-bottom-navigation')?.getBoundingClientRect()
      const boundaryLeft = bounds?.left || 0
      const boundaryRight = bounds?.right || window.innerWidth
      const boundaryTop = bounds?.top || 0
      const boundaryBottom = !dialog && navigation?.height ? navigation.top : window.innerHeight
      const width = Math.min(300, boundaryRight - boundaryLeft - 32)
      const maxHeight = Math.max(80, boundaryBottom - boundaryTop - 32)
      const height = Math.min(explanationRef.current.getBoundingClientRect().height, maxHeight)
      const left = Math.max(boundaryLeft + 16, Math.min(anchor.left, boundaryRight - width - 16))
      const below = anchor.bottom + 6
      const top = below + height <= boundaryBottom - 16 ? below
        : Math.max(boundaryTop + 16, Math.min(anchor.top - height - 6, boundaryBottom - height - 16))
      setPosition({ left, top, width, maxHeight })
    }
    placeExplanation()
    window.addEventListener('resize', placeExplanation)
    window.addEventListener('scroll', placeExplanation, true)
    return () => {
      window.removeEventListener('resize', placeExplanation)
      window.removeEventListener('scroll', placeExplanation, true)
    }
  }, [explanationOpen, portalTarget])

  useEffect(() => {
    if (!explanationOpen) return
    function handleOutsidePointer(event) {
      if (!badgeRef.current?.contains(event.target) && !explanationRef.current?.contains(event.target)) setExplanationOpen(false)
    }
    function handleEscape(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setExplanationOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutsidePointer)
    document.addEventListener('keydown', handleEscape, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointer)
      document.removeEventListener('keydown', handleEscape, true)
    }
  }, [explanationOpen])

  function showExplanation() {
    window.clearTimeout(hoverTimerRef.current)
    setExplanationOpen(true)
  }

  function scheduleHide() {
    window.clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = window.setTimeout(() => {
      if (!badgeRef.current?.contains(document.activeElement)) setExplanationOpen(false)
    }, 120)
  }

  return (
    <span className="tutor-approval" ref={badgeRef} onMouseEnter={showExplanation} onMouseLeave={scheduleHide} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExplanationOpen(false) }}>
      <button className="tutor-approval-button" type="button" aria-label={`Approval for ${tutorName}: ${courseName}`} aria-describedby={explanationId} aria-expanded={explanationOpen} onFocus={showExplanation} onClick={showExplanation}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m10 2 2.2 1.2 2.5.3.3 2.5L16 8.2l-1.2 2.2-.3 2.5-2.5.3-2.2 1.2-2.2-1.2-2.5-.3-.3-2.5L3.6 8.2l1.2-2.2.3-2.5 2.5-.3L10 2Z" />
          <path d="m7.2 8.2 1.8 1.8 3.3-3.3" />
        </svg>
      </button>
      {portalTarget && createPortal(
        <span className="tutor-approval-explanation" style={position} id={explanationId} ref={explanationRef} role="tooltip" hidden={!explanationOpen} onMouseEnter={showExplanation} onMouseLeave={scheduleHide}>
          <strong>Approved to tutor this subject</strong>
          <span>{courseName}</span>
          <span>StudyCircle approval applies to this subject.</span>
        </span>, portalTarget,
      )}
    </span>
  )
}

export function TutorRating({ tutor }) {
  const review = getTutorReviewSummary(tutor)
  return (
    <span className="tutor-review-summary">
      {review.hasReviews ? (
        <>
          <svg className="rating-star" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m10 2 2.4 4.8 5.3.8-3.9 3.7.9 5.3-4.7-2.5-4.7 2.5.9-5.3-3.9-3.7 5.3-.8L10 2Z" />
          </svg>
          <span>{review.rating}<span className="visually-hidden"> out of 5 stars</span></span>
          <span className="review-count">({review.countLabel})</span>
        </>
      ) : <span className="review-count">{review.label}</span>}
    </span>
  )
}