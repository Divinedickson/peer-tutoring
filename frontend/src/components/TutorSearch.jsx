import { useId } from 'react'
import './TutorSearch.css'

// Keep the original search control and responsive styling; results now come
// exclusively from live availability, with no preview suggestion catalog.
export default function TutorSearch({ value, onChange, inputRef }) {
  const inputId = useId()
  const instructionsId = useId()
  return <div className="tutor-search-container">
    <form className="tutor-search" role="search" aria-label="Find a tutor" onSubmit={(event) => event.preventDefault()}>
      <svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" />
      </svg>
      <label className="visually-hidden" htmlFor={inputId}>Search by tutor name, course title, or course code</label>
      <input id={inputId} ref={inputRef} type="search" enterKeyHint="search" value={value}
        onChange={(event) => onChange(event.target.value)} aria-describedby={instructionsId}
        placeholder="Search a tutor, course title, or course code" autoComplete="off" spellCheck={false} />
      {value && <button className="search-clear" type="button" aria-label="Clear search text" onClick={() => { onChange(''); inputRef.current?.focus() }}><span aria-hidden="true">×</span></button>}
    </form>
    <span className="visually-hidden" id={instructionsId}>Available results update as you type. Search by tutor name, course title, or course code.</span>
  </div>
}
