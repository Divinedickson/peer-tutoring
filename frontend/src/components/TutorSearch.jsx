import { useEffect, useId, useRef, useState } from 'react'
import { getSearchSuggestions } from '../utils/tutorSearch.js'
import { getTutorReviewSummary, hasSubjectApproval } from '../utils/tutorTrust.js'
import './TutorSearch.css'

const suggestionGroups = [
  { type: 'course', label: 'Courses' },
  { type: 'tutor', label: 'Tutors' },
  { type: 'topic', label: 'Topics to get help with' },
]

function tutorCountLabel(count) {
  return `${count} ${count === 1 ? 'tutor' : 'tutors'}`
}

function SuggestionContent({ suggestion }) {
  if (suggestion.type === 'tutor') {
    const { tutor, course } = suggestion
    const canRequest = hasSubjectApproval(tutor, course.id)
    const review = getTutorReviewSummary(tutor)
    const nextSession = canRequest ? tutor.sessions.find((session) => session.availableSeats > 0) : undefined

    return (
      <>
        <span className="search-suggestion-avatar" aria-hidden="true">{tutor.initials}</span>
        <span className="search-suggestion-copy">
          <strong>{tutor.name}</strong>
          <span>{course.name}</span>
          {!canRequest ? <span className="search-suggestion-session is-unapproved">Subject approval required</span> : nextSession && <span className="search-suggestion-session">{nextSession.day}, {nextSession.time} · Free</span>}
        </span>
        <span className="search-suggestion-meta">
          {review.hasReviews ? <><span aria-hidden="true">★ </span>{review.rating} <span className="visually-hidden">out of 5, </span>({review.countLabel})</> : review.label}
        </span>
      </>
    )
  }

  const { course } = suggestion
  return (
    <>
      {suggestion.type === 'course' ? (
        <span
          className="search-suggestion-photo"
          style={{ backgroundPosition: `${(course.artIndex % 3) * 50}% ${Math.floor(course.artIndex / 3) * 100}%` }}
          aria-hidden="true"
        />
      ) : <span className="search-suggestion-topic-icon" aria-hidden="true">#</span>}
      <span className="search-suggestion-copy">
        <strong>{suggestion.label}</strong>
        <span>
          {suggestion.type === 'course'
            ? `${tutorCountLabel(suggestion.tutorCount)} · ${course.category === 'college' ? 'College course' : 'Practical skill'}`
            : course.name}
        </span>
      </span>
      <span className="search-suggestion-meta">
        {suggestion.type === 'course' ? 'Free tutoring' : tutorCountLabel(suggestion.tutorCount)}
      </span>
    </>
  )
}

function TutorSearch({ value, onChange, onSelectSuggestion, inputRef, courses, tutors, timeZoneLabel }) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const listboxRef = useRef(null)
  const listboxId = useId()
  const inputId = useId()
  const instructionsId = useId()
  const suggestions = getSearchSuggestions(value, courses, tutors)
  const popupOpen = isOpen && value.trim().length > 0
  const activeSuggestion = popupOpen ? suggestions[activeIndex] : undefined

  useEffect(() => {
    if (popupOpen && activeIndex >= 0) {
      listboxRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
    }
  }, [activeIndex, popupOpen])

  function closeSuggestions() {
    setIsOpen(false)
    setActiveIndex(-1)
  }

  function selectSuggestion(suggestion) {
    onSelectSuggestion(suggestion)
    inputRef.current?.focus()
    closeSuggestions()
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (activeSuggestion) selectSuggestion(activeSuggestion)
    else closeSuggestions()
  }

  function handleKeyDown(event) {
    if (event.nativeEvent.isComposing) return

    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && suggestions.length > 0) {
      event.preventDefault()
      setIsOpen(true)
      setActiveIndex((current) => {
        if (!popupOpen || current < 0) return event.key === 'ArrowDown' ? 0 : suggestions.length - 1
        return (current + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length
      })
    } else if (event.key === 'Escape' && popupOpen) {
      event.preventDefault()
      closeSuggestions()
    }
  }

  return (
    <div
      className="tutor-search-container"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) closeSuggestions()
      }}
    >
      <form className="tutor-search" role="search" aria-label="Find a tutor" onSubmit={handleSubmit}>
        <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 5 5" />
        </svg>
        <label className="visually-hidden" htmlFor={inputId}>Search a course, tutor, or topic</label>
        <input
          id={inputId}
          ref={inputRef}
          type="search"
          role="combobox"
          value={value}
          onChange={(event) => {
            onChange(event.target.value)
            setActiveIndex(-1)
            setIsOpen(true)
          }}
          onFocus={() => setIsOpen(true)}
          onClick={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          aria-autocomplete="list"
          aria-expanded={popupOpen}
          aria-controls={popupOpen ? listboxId : undefined}
          aria-activedescendant={activeSuggestion ? `${listboxId}-${activeSuggestion.id}` : undefined}
          aria-describedby={instructionsId}
          placeholder="Search a course, tutor, or topic"
          autoComplete="off"
          spellCheck={false}
        />
        {value && (
          <button
            className="search-clear"
            type="button"
            aria-label="Clear search text"
            onClick={() => {
              onChange('')
              inputRef.current?.focus()
              closeSuggestions()
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
        <button className="search-submit" type="submit" onFocus={closeSuggestions}>Search</button>
      </form>
      <span className="visually-hidden" id={instructionsId}>Results update as you type. Use the up and down arrow keys to explore suggestions, Enter to choose, and Escape to close.</span>
      <span className="visually-hidden" role="status">
        {popupOpen && (suggestions.length > 0 ? `${suggestions.length} suggestions available.` : 'No suggestions found. Try another course, tutor, or topic.')}
      </span>
      {popupOpen && (
        <div className="search-suggestions">
          <div className="search-suggestions-heading">
            <span>Suggestions</span>
            <span>Across all courses</span>
          </div>
          <div ref={listboxRef} id={listboxId} className="search-suggestion-list" role="listbox" aria-label="Course, tutor, and topic suggestions">
            {suggestionGroups.map((group) => {
              const groupSuggestions = suggestions.filter((suggestion) => suggestion.type === group.type)
              if (groupSuggestions.length === 0) return null
              const groupId = `${listboxId}-${group.type}-heading`

              return (
                <div role="group" aria-labelledby={groupId} key={group.type} className="search-suggestion-group">
                  <p className="search-suggestion-group-title" id={groupId}>{group.label}</p>
                  {groupSuggestions.map((suggestion) => {
                    const index = suggestions.indexOf(suggestion)
                    return (
                      <button
                        key={suggestion.id}
                        id={`${listboxId}-${suggestion.id}`}
                        className="search-suggestion"
                        type="button"
                        role="option"
                        tabIndex={-1}
                        aria-selected={activeIndex === index}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => selectSuggestion(suggestion)}
                      >
                        <SuggestionContent suggestion={suggestion} />
                      </button>
                    )
                  })}
                </div>
              )
            })}
            {suggestions.length === 0 && (
              <div className="search-suggestions-empty" role="presentation">
                <strong>No suggestions yet</strong>
                <span>Try a subject like Python, a topic like debugging, or a tutor’s name.</span>
              </div>
            )}
          </div>
          <div className="search-suggestions-footer">
            <span>Sample profiles · Times in {timeZoneLabel}</span>
            <span className="search-keyboard-hint">↑ ↓ to explore · Enter to choose</span>
          </div>
        </div>
      )}
    </div>
  )
}

export default TutorSearch
