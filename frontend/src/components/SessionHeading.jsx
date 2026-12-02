export default function SessionHeading({ session, id }) {
  return <header className="live-session-heading"><h2 id={id}>{session.course_title}</h2><p className="live-session-topic">{session.topic}</p></header>
}
