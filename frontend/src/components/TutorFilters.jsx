import { useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { filterOptions } from '../data/filterOptions.js'
import './TutorFilters.css'

function SelectField({ label, value, onChange, options, hint, compact = false }) {
  const id = useId()
  return (
    <div className={`filter-field${compact ? ' filter-field-compact' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)} aria-describedby={hint ? `${id}-hint` : undefined}>
        {options.map((option) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}
      </select>
      {hint && <p className="filter-hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  )
}

export function ActiveTutorFilters({ chips, onRemove, onClearAll }) {
  if (chips.length === 0) return null
  return (
    <div className="active-tutor-filters" role="group" aria-label="Active filters">
      {chips.map((chip) => (
        <button className="active-filter-chip" key={chip.key} type="button" onClick={() => onRemove(chip.key)} aria-label={`Remove ${chip.label}`}>
          <span>{chip.label}</span><span className="filter-chip-remove" aria-hidden="true">×</span>
        </button>
      ))}
      <button className="active-filters-clear" type="button" onClick={onClearAll}>Clear all</button>
    </div>
  )
}

function TutorFilterFields({ filters, onChange, universities, learnerSchoolId, onSchoolChange, timeZoneLabel, today }) {
  const [schoolPickerOpen, setSchoolPickerOpen] = useState(false)
  const dateId = useId()
  const schoolId = useId()
  const school = universities.find((university) => university.id === learnerSchoolId)
  const extraCount = ['language', 'minRating', 'year'].filter((key) => filters[key]).length
  const change = (key) => (value) => onChange(key, value)

  return (
    <>
      <div className="primary-tutor-filters">
        <fieldset className="availability-filters">
          <legend>Availability</legend>
          <SelectField label="Available day" value={filters.availability} onChange={change('availability')} options={filterOptions.availability} compact />
          {filters.availability === 'date' && (
            <div className="filter-field filter-date-field">
              <label htmlFor={dateId}>Session date</label>
              <input id={dateId} type="date" min={today} value={filters.date} onChange={(event) => onChange('date', event.target.value)} />
            </div>
          )}
          <SelectField label="Time of day" value={filters.timeOfDay} onChange={change('timeOfDay')} options={filterOptions.timeOfDay} compact />
          <p className="filter-hint">Times in {timeZoneLabel}</p>
        </fieldset>
        <SelectField label="Session format" value={filters.format} onChange={change('format')} options={filterOptions.format} />
        <SelectField label="Learning level" value={filters.level} onChange={change('level')} options={filterOptions.level} hint="The level of support offered." />
        <SelectField label="Session duration" value={filters.duration} onChange={change('duration')} options={filterOptions.duration} />
        <div className="school-filter">
          <SelectField label="School or university" value={filters.school} onChange={change('school')} options={filterOptions.school.map((option) => ({ ...option, disabled: option.value === 'my-school' && !learnerSchoolId }))} />
          {school && <p className="filter-school-name">Your school: {school.name}</p>}
          <button className="filter-school-link" type="button" aria-expanded={schoolPickerOpen} aria-controls={schoolId} onClick={() => setSchoolPickerOpen((open) => !open)}>
            {schoolPickerOpen ? 'Close school selection' : school ? 'Change your school' : 'Add your school'}
          </button>
          <div className="school-picker" id={schoolId} hidden={!schoolPickerOpen}>
            <SelectField label="Your school" value={learnerSchoolId} onChange={onSchoolChange} options={[{ value: '', label: 'Choose your school', disabled: true }, ...universities.map((university) => ({ value: university.id, label: university.name }))]} />
            <p className="filter-hint">Sample schools for this preview. Your choice applies to this search.</p>
          </div>
        </div>
      </div>
      <details className="extra-tutor-filters">
        <summary><span>More filters{extraCount > 0 && <span className="filter-count">{extraCount}</span>}</span><span className="extra-filter-chevron" aria-hidden="true">⌄</span></summary>
        <div className="extra-tutor-filter-fields">
          <SelectField label="Teaching language" value={filters.language} onChange={change('language')} options={filterOptions.language} />
          <SelectField label="Tutor rating" value={filters.minRating} onChange={change('minRating')} options={filterOptions.minRating} hint="Any rating includes tutors without reviews." />
          <SelectField label="Tutor year" value={filters.year} onChange={change('year')} options={filterOptions.year} />
        </div>
      </details>
    </>
  )
}

function TutorFilters({ filters, onChange, onClearAll, universities, learnerSchoolId, onSchoolChange, timeZoneLabel, today, activeCount, resultCount, onShowResults, controlsRef }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const sheetId = useId()
  const titleId = useId()
  const toggleRef = useRef(null)
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const desktopPanelRef = useRef(null)
  const showResultsAfterClose = useRef(false)
  const fieldProps = { filters, onChange, universities, learnerSchoolId, onSchoolChange, timeZoneLabel, today }

  useEffect(() => {
    const mobileLayout = window.matchMedia('(max-width: 1023px)')
    function handleLayoutChange() {
      if (!mobileLayout.matches && dialogRef.current?.open) dialogRef.current.close()
    }
    mobileLayout.addEventListener('change', handleLayoutChange)
    return () => mobileLayout.removeEventListener('change', handleLayoutChange)
  }, [])

  useLayoutEffect(() => {
    if (!mobileOpen) return
    const { scrollX, scrollY } = window
    const body = document.body
    const previous = { position: body.style.position, top: body.style.top, width: body.style.width, overflow: body.style.overflow }
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.width = '100%'
    body.style.overflow = 'hidden'
    return () => {
      Object.assign(body.style, previous)
      window.scrollTo(scrollX, scrollY)
    }
  }, [mobileOpen])

  function openSheet() {
    if (!dialogRef.current || dialogRef.current.open) return
    showResultsAfterClose.current = false
    dialogRef.current.showModal()
    setMobileOpen(true)
    closeRef.current?.focus({ preventScroll: true })
  }

  useImperativeHandle(controlsRef, () => ({
    open() {
      if (window.matchMedia('(max-width: 1023px)').matches) openSheet()
      else {
        const firstControl = desktopPanelRef.current?.querySelector('select')
        firstControl?.scrollIntoView({ block: 'center' })
        firstControl?.focus({ preventScroll: true })
      }
    },
  }))

  function handleClose() {
    const showResults = showResultsAfterClose.current
    showResultsAfterClose.current = false
    setMobileOpen(false)
    requestAnimationFrame(() => {
      if (dialogRef.current?.open) return
      if (showResults && onShowResults) onShowResults()
      else if (window.matchMedia('(max-width: 1023px)').matches) toggleRef.current?.focus({ preventScroll: true })
      else desktopPanelRef.current?.querySelector('select')?.focus({ preventScroll: true })
    })
  }

  function handleBackdropClick(event) {
    if (event.target !== event.currentTarget) return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) {
      dialogRef.current.close()
    }
  }

  return (
    <aside className="tutor-filter-sidebar" aria-label="Tutor filters">
      <button className="mobile-filter-toggle" type="button" ref={toggleRef} aria-controls={sheetId} aria-haspopup="dialog" aria-expanded={mobileOpen} onClick={openSheet}>
        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" /><path d="M7 3v4m6 1v4m-7 1v4" /></svg>
        <span>Filters{activeCount > 0 && <span className="filter-count">{activeCount}</span>}</span>
        <span className="mobile-filter-toggle-label">Refine results</span>
      </button>

      <div className="tutor-filter-panel" ref={desktopPanelRef}>
        <div className="filter-panel-heading">
          <h2>Filters</h2>
          <button className="filter-reset" type="button" onClick={onClearAll}>Clear all</button>
        </div>
        <TutorFilterFields {...fieldProps} />
      </div>

      <dialog className="mobile-filter-sheet" id={sheetId} ref={dialogRef} aria-labelledby={titleId} onClose={handleClose} onClick={handleBackdropClick}>
        <div className="filter-sheet-heading">
          <h2 id={titleId}>Filters</h2>
          <button className="filter-reset" type="button" onClick={onClearAll}>Clear all</button>
          <button className="filter-sheet-close" ref={closeRef} type="button" aria-label="Close filters" onClick={() => dialogRef.current.close()}>
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" /></svg>
          </button>
        </div>
        <div className="filter-sheet-body">
          <TutorFilterFields {...fieldProps} />
        </div>
        <div className="filter-sheet-footer">
          <button className="mobile-show-results" type="button" aria-live="polite" aria-atomic="true" onClick={() => { showResultsAfterClose.current = true; dialogRef.current.close() }}>
            Show {resultCount} {resultCount === 1 ? 'tutor' : 'tutors'}
          </button>
        </div>
      </dialog>
    </aside>
  )
}

export default TutorFilters
