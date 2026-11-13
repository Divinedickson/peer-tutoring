import { normalizeSavedLearningFocus } from '../utils/bookingTopics.js'

export default function BookingLearningFocus({ learningFocus, note }) {
  const focus = normalizeSavedLearningFocus(learningFocus)
  if (!focus.topics.length && !focus.otherTopic && !note) return null
  return (
    <section className="booking-learning-focus" aria-label="Requested learning topics">
      {(focus.topics.length > 0 || focus.otherTopic) && <h3>Learning focus</h3>}
      {focus.topics.length > 0 && <ul>{focus.topics.map((topic) => <li key={topic.id}><span>{topic.label}</span><small>{topic.listedByTutor ? 'Listed by tutor' : 'Tutor confirmation needed'}</small></li>)}</ul>}
      {focus.otherTopic && <div className="booking-learning-other"><strong>Other topic</strong><p>{focus.otherTopic}</p><span>Tutor confirmation needed</span></div>}
      {note && <div className="booking-learning-note"><strong>Extra learning details</strong><p>{note}</p></div>}
    </section>
  )
}
