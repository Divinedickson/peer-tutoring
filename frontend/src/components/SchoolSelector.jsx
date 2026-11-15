import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { getSchoolName, schoolNameLimit, unlistedSchoolId } from '../utils/schoolSelection.js'
import { schoolLocation, searchSchoolSuggestions } from '../utils/schoolSuggestions.js'
import './SchoolSelector.css'

function SchoolSelector({ id: suppliedId, label = 'School or university', schools, value, customName = '', onChange, onCustomChange, optional = true, allowUnlisted = true, requireCustom = false, disabled = false, error, compact = false, hint }) {
  const generatedId = useId()
  const id = suppliedId || generatedId
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(-1)
  const inputRef = useRef(null)
  const customRef = useRef(null)
  const listRef = useRef(null)
  const selected = value === unlistedSchoolId ? "My school isn't listed" : getSchoolName(value, customName, schools)
  const matching = useMemo(() => searchSchoolSuggestions(schools, query), [schools, query])
  const options = [
    ...(optional && !query.trim() ? [{ id: '', name: 'No school selected' }] : []),
    ...matching.items,
    ...(allowUnlisted ? [{ id: unlistedSchoolId, name: "My school isn't listed" }] : []),
  ]
  const activeOption = activeIndex >= 0 && activeIndex < options.length ? `${id}-option-${activeIndex}` : undefined

  useEffect(() => {
    if (!open || !activeOption) return
    const list = listRef.current
    const option = document.getElementById(activeOption)
    if (!list || !option) return
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight
  }, [activeOption, open])

  function closePicker() {
    setOpen(false)
    setQuery('')
    setActiveIndex(-1)
  }

  function openPicker() {
    setQuery('')
    setActiveIndex(-1)
    setOpen(true)
  }

  function choose(option) {
    if (disabled) return
    onChange(option.id)
    closePicker()
    if (option.id === unlistedSchoolId) requestAnimationFrame(() => customRef.current?.focus())
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      closePicker()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      setOpen(true)
      setActiveIndex((current) => event.key === 'ArrowDown' ? Math.min(current + 1, options.length - 1) : current < 0 ? options.length - 1 : Math.max(0, current - 1))
    } else if (open && (event.key === 'Home' || event.key === 'End') && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      setActiveIndex(event.key === 'Home' ? 0 : options.length - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (open && options[activeIndex]) choose(options[activeIndex])
      else setOpen(true)
    } else if (event.key === 'Tab') closePicker()
  }

  return (
    <div className={`school-selector${compact ? ' school-selector-compact' : ''}`} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) closePicker() }}>
      <label className="school-selector-label" htmlFor={id}>{label}{optional && <span className="school-selector-optional">Optional</span>}</label>
      <div className="school-selector-control">
        <input
          id={id}
          ref={inputRef}
          type="text"
          disabled={disabled}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open ? activeOption : undefined}
          aria-describedby={`${id}-hint${error && value !== unlistedSchoolId ? ` ${id}-error` : ''}`}
          aria-required={!optional || undefined}
          aria-invalid={Boolean(error) || undefined}
          autoComplete="off"
          value={open ? query : selected}
          placeholder={open ? 'Search schools' : 'Choose a school'}
          onFocus={openPicker}
          onClick={() => { if (!open) openPicker() }}
          onChange={(event) => { setQuery(event.target.value); setActiveIndex(-1); setOpen(true) }}
          onKeyDown={handleKeyDown}
        />
        <button type="button" disabled={disabled} tabIndex={-1} aria-label={`${open ? 'Close' : 'Show'} school list`} aria-controls={`${id}-list`} aria-expanded={open} onPointerDown={(event) => event.preventDefault()} onClick={() => { if (open) closePicker(); else { openPicker(); inputRef.current?.focus() } }}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={open ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'} /></svg>
        </button>
      </div>
      <p className="school-selector-hint" id={`${id}-hint`}>{hint || 'Choose a listed school, or select "My school isn\'t listed" to enter yours.'}</p>
      <div className="school-selector-results" hidden={!open}>
        <p className="school-selector-count" role="status">{matching.needsQuery ? 'Type at least two letters to search schools.' : matching.total ? `Showing ${matching.items.length} of ${matching.total} matching ${matching.total === 1 ? 'school' : 'schools'}.` : 'No listed schools match your search.'}</p>
        <ul id={`${id}-list`} ref={listRef} className="school-selector-options" role="listbox" aria-label={`${label} choices`}>
          {options.map((option, index) => (
            <li key={option.id} id={`${id}-option-${index}`} role="option" aria-selected={value === option.id} data-active={activeIndex === index || undefined} className={option.id === unlistedSchoolId ? 'school-selector-other' : undefined} onPointerDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
              <span className="school-selector-option-label"><span>{option.name}</span>{schoolLocation(option) && <small>{schoolLocation(option)}</small>}</span>{value === option.id && <span className="school-selector-check" aria-hidden="true">✓</span>}
            </li>
          ))}
        </ul>
      </div>
      {error && value !== unlistedSchoolId && <p className="school-selector-error" id={`${id}-error`}>{error}</p>}
      {allowUnlisted && value === unlistedSchoolId && (
        <div className="school-selector-custom">
          <label htmlFor={`${id}-custom`}>Enter your school or university{requireCustom && <span aria-hidden="true"> *</span>}</label>
          <input id={`${id}-custom`} ref={customRef} type="text" value={customName} onChange={(event) => onCustomChange(event.target.value)} maxLength={schoolNameLimit} required={requireCustom} aria-invalid={error ? true : undefined} aria-describedby={`${id}-custom-hint${error ? ` ${id}-error` : ''}`} placeholder="Type your school's full name" autoComplete="organization" />
          <p className="school-selector-hint" id={`${id}-custom-hint`}>Use the full name. This won't add the school to the listed catalog.</p>
          {error && <p className="school-selector-error" id={`${id}-error`}>{error}</p>}
        </div>
      )}
    </div>
  )
}

export default SchoolSelector
