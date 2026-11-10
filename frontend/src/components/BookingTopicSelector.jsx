import { useId, useRef, useState } from 'react'
import { filterBookingTopics, getBookingTopics, otherTopicLimit } from '../utils/bookingTopics.js'

export default function BookingTopicSelector({ tutor, course, value, onChange, disabled, error, controlsRef }) {
  const id = useId()
  const [query, setQuery] = useState('')
  const customRef = useRef(null)
  const searchRef = useRef(null)
  const topics = getBookingTopics(course.id, tutor).sort((a, b) => Number(b.listedByTutor) - Number(a.listedByTutor) || a.label.localeCompare(b.label))
  const visibleTopics = filterBookingTopics(topics, query)
  const selected = topics.filter((topic) => value.topicIds.includes(topic.id))
  const needsConfirmation = selected.some((topic) => !topic.listedByTutor) || value.otherTopicEnabled
  const customInvalid = Boolean(error && value.otherTopicEnabled && value.otherTopic.trim().length < 2)

  function toggleTopic(topicId) {
    onChange({ ...value, topicIds: value.topicIds.includes(topicId) ? value.topicIds.filter((item) => item !== topicId) : [...value.topicIds, topicId] })
  }

  function removeSelection(topicId) {
    if (topicId) toggleTopic(topicId)
    else toggleOther(false)
    requestAnimationFrame(() => (searchRef.current || controlsRef.current?.querySelector('input[type="checkbox"]'))?.focus())
  }

  function toggleOther(checked) {
    onChange({ ...value, otherTopicEnabled: checked, otherTopic: checked ? value.otherTopic : '' })
    if (checked) requestAnimationFrame(() => customRef.current?.focus())
  }

  return (
    <fieldset className="booking-topic-selector" ref={controlsRef} disabled={disabled} aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`}>
      <legend>What topics would you like help with?</legend>
      <p className="booking-hint" id={`${id}-hint`}>Choose one or more topics for {course.name}. For a short session, focus on a few priorities.</p>
      <p className="booking-topic-legend"><span>Listed by tutor</span> appears on {tutor.name.split(' ')[0]}'s profile. Other choices need their confirmation.</p>
      {topics.length > 6 && (
        <div className="booking-topic-search">
          <label className="visually-hidden" htmlFor={`${id}-search`}>Search topics in {course.name}</label>
          <input id={`${id}-search`} ref={searchRef} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search course topics" autoComplete="off" onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
          {query && <button type="button" aria-label="Clear topic search" onClick={() => { setQuery(''); searchRef.current?.focus() }}>×</button>}
        </div>
      )}
      {(selected.length > 0 || value.otherTopicEnabled) && (
        <div className="booking-selected-topics" role="group" aria-label="Selected topics">
          {selected.map((topic) => <button key={topic.id} type="button" aria-label={`Remove topic ${topic.label}`} onClick={() => removeSelection(topic.id)}><span>{topic.label}</span><span aria-hidden="true">×</span></button>)}
          {value.otherTopicEnabled && <button type="button" aria-label="Remove other topic" onClick={() => removeSelection(null)}><span>Other topic</span><span aria-hidden="true">×</span></button>}
        </div>
      )}
      <p className="booking-topic-count" role="status">{query ? `${visibleTopics.length} matching ${visibleTopics.length === 1 ? 'topic' : 'topics'} · ` : ''}{selected.length + Number(value.otherTopicEnabled)} selected</p>
      {visibleTopics.length > 0 ? (
        <div className="booking-topic-options">
          {visibleTopics.map((topic) => (
            <label className="booking-topic-option" key={topic.id}>
              <input type="checkbox" checked={value.topicIds.includes(topic.id)} onChange={() => toggleTopic(topic.id)} />
              <span><strong>{topic.label}</strong><span className={topic.listedByTutor ? 'booking-topic-listed' : 'booking-topic-confirm'}>{topic.listedByTutor ? 'Listed by tutor' : 'Ask tutor first'}</span></span>
            </label>
          ))}
        </div>
      ) : <p className="booking-topic-empty">{topics.length ? 'No listed topics match your search. Try another word or choose Other topic below.' : 'No topic list is available for this course yet. Choose Other topic below.'}</p>}
      <label className="booking-other-topic-toggle"><input type="checkbox" checked={value.otherTopicEnabled} onChange={(event) => toggleOther(event.target.checked)} /><span>Other topic <span>Not seeing what you need? Enter it yourself.</span></span></label>
      {value.otherTopicEnabled && (
        <div className="booking-other-topic-field">
          <label htmlFor={`${id}-other`}>Describe your other topic <span aria-hidden="true">*</span></label>
          <input id={`${id}-other`} ref={customRef} type="text" value={value.otherTopic} onChange={(event) => onChange({ ...value, otherTopic: event.target.value })} required maxLength={otherTopicLimit} aria-invalid={customInvalid || undefined} aria-describedby={`${id}-other-hint${error ? ` ${id}-error` : ''}`} placeholder="For example, working with CSV files" />
          <p className="booking-hint" id={`${id}-other-hint`}>Give the topic a short, clear name. Add context in the optional details below. {value.otherTopic.length}/{otherTopicLimit}</p>
        </div>
      )}
      {needsConfirmation && <p className="booking-topic-confirmation">Some choices aren't listed on this tutor's profile. Your tutor will need to confirm they can help before accepting.</p>}
      {error && <p className="booking-topic-validation" id={`${id}-error`}>{error}</p>}
    </fieldset>
  )
}
