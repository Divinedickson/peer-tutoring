import './SessionHistoryHeader.css'

export default function SessionHistoryHeader({ title, timeZone, headingRef, showRefresh, refreshLabel, refreshDisabled, onRefresh }) {
  return <header className="student-account-intro session-history-header">
    <div><h1 id="page-title" tabIndex={-1} ref={headingRef}>{title}</h1><p>Times shown in {timeZone}.</p></div>
    {showRefresh && <button className="application-secondary" type="button" disabled={refreshDisabled} onClick={onRefresh}>{refreshLabel}</button>}
  </header>
}
