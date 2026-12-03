export default function JoinClickStatus({ booking }) {
  if (booking.both_join_clicked === undefined) return null
  const label = booking.both_join_clicked ? 'Both clicked Join'
    : booking.student_join_clicked_at ? 'Student clicked Join; waiting for tutor'
      : booking.tutor_join_clicked_at ? 'Tutor clicked Join; waiting for student' : 'Neither has clicked Join yet'
  return <p className="student-field-hint"><strong>{label}</strong><br />Join clicks are separate from attendance confirmation.</p>
}
