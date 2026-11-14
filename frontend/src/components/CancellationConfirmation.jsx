import { useEffect, useId, useRef, useState } from 'react'
import './CancellationConfirmation.css'

export default function CancellationConfirmation({ kind, id, disabled, pending, onConfirm }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [invalid, setInvalid] = useState(false)
  const heading = useRef(null)
  const trigger = useRef(null)
  const labelId = useId()
  const tutor = kind === 'session'

  useEffect(() => { if (open) heading.current?.focus() }, [open])

  function submit(event) {
    event.preventDefault()
    if (disabled) return
    if (tutor && !reason.trim()) { setInvalid(true); return }
    onConfirm(reason)
  }

  return <div className="live-cancellation">
    {!open ? <button type="button" className="application-secondary" disabled={disabled} ref={trigger} onClick={() => setOpen(true)}>Cancel {kind}</button> :
      <form aria-labelledby={labelId} onSubmit={submit} aria-busy={pending}>
        <h3 id={labelId} ref={heading} tabIndex={-1}>Cancel {kind} {id}?</h3>
        <p>{tutor
          ? 'This will cancel the session and all its confirmed bookings. The session and bookings will stay in history, and students will lose meeting access.'
          : 'This will release your seat and remove your meeting access. Your cancelled booking will stay in history. The tutoring session will remain scheduled.'}</p>
        {tutor && <label className="student-field">Cancellation reason (required)
          <textarea required rows={3} value={reason} disabled={disabled} aria-invalid={invalid} aria-describedby={invalid ? `${labelId}-error` : undefined} onChange={(event) => { setReason(event.target.value); setInvalid(false) }} />
          {invalid && <span id={`${labelId}-error`} className="student-field-error" role="alert">Enter a nonblank reason.</span>}
        </label>}
        <div className="student-form-actions">
          <button type="submit" className="application-primary" disabled={disabled}>{pending ? 'Cancelling…' : `Confirm cancellation of ${kind}`}</button>
          <button type="button" className="application-secondary" disabled={disabled} onClick={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()) }}>Keep {kind}</button>
        </div>
      </form>}
  </div>
}
