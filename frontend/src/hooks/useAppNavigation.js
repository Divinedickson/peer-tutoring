import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createNavigationId, navigationHref, normalizeNavigation, parseNavigation } from '../utils/navigation.js'

const historyKey = 'studycircleNavigation'
const snapshots = new Map()

function documentPosition() {
  return { x: window.scrollX, y: document.body.style.position === 'fixed' ? Math.max(0, -parseFloat(document.body.style.top) || 0) : window.scrollY }
}

function readSnapshot() {
  const stored = window.history.state?.[historyKey]
  const cached = stored?.id ? snapshots.get(stored.id) || stored : null
  const ui = parseNavigation(window.location, cached?.ui)
  const url = navigationHref(ui)
  return cached?.url === url ? { ...cached, ui, intent: 'restore' }
    : { id: createNavigationId(), ui, url, scroll: { x: 0, y: 0 }, panelScroll: 0, focusKey: '', parentId: '', intent: 'restore' }
}

function persist(snapshot, method = 'replaceState') {
  snapshots.set(snapshot.id, snapshot)
  const { intent: _intent, ...record } = snapshot
  window.history[method]({ ...window.history.state, [historyKey]: record }, '', snapshot.url)
}

export default function useAppNavigation() {
  const [snapshot, setSnapshot] = useState(readSnapshot)
  const currentRef = useRef(snapshot)
  const saveTimerRef = useRef(null)

  function capture() {
    const current = currentRef.current
    const panel = current.ui.profileId ? document.querySelector('.booking-panel[open] .booking-panel-body') : null
    const next = { ...current, scroll: documentPosition(), panelScroll: panel ? panel.scrollTop : current.panelScroll, focusKey: document.activeElement?.dataset?.focusKey || current.focusKey }
    currentRef.current = next
    snapshots.set(next.id, next)
    if (window.history.state?.[historyKey]?.id === next.id) persist(next)
    return next
  }

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    persist(currentRef.current)
    function handlePop() {
      capture()
      const next = readSnapshot()
      currentRef.current = next
      setSnapshot(next)
    }
    function scheduleSave() {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(capture, 120)
    }
    window.addEventListener('popstate', handlePop)
    window.addEventListener('scroll', scheduleSave)
    window.addEventListener('pagehide', capture)
    window.addEventListener('beforeunload', capture)
    return () => {
      window.clearTimeout(saveTimerRef.current)
      window.history.scrollRestoration = previousRestoration
      window.removeEventListener('popstate', handlePop)
      window.removeEventListener('scroll', scheduleSave)
      window.removeEventListener('pagehide', capture)
      window.removeEventListener('beforeunload', capture)
    }
  }, [])

  useLayoutEffect(() => {
    if (snapshot.intent === 'preserve') return
    const frame = requestAnimationFrame(() => {
      const { x, y } = snapshot.scroll
      if (document.body.style.position === 'fixed') document.body.style.top = `-${y}px`
      else window.scrollTo(x, y)
      if (snapshot.ui.profileId) return
      const restored = snapshot.intent === 'restore' && snapshot.focusKey
        ? document.querySelector(`[data-focus-key="${CSS.escape(snapshot.focusKey)}"]`) : null
      const target = restored || (snapshot.intent === 'results' ? document.querySelector('#tutor-results-title')
        : snapshot.ui.activePage === 'browse' ? document.querySelector('#page-title')
          : snapshot.ui.activePage === 'sessions' ? document.querySelector('#my-sessions-title')
            : snapshot.ui.activePage === 'teach' || snapshot.ui.activePage === 'not-found' ? document.querySelector('#page-title') : null)
      target?.focus({ preventScroll: true })
      if (snapshot.intent === 'results') target?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [snapshot])

  function update(patch, { push = false, intent = 'preserve', profile = false } = {}) {
    const previous = capture()
    const ui = normalizeNavigation({ ...previous.ui, ...(typeof patch === 'function' ? patch(previous.ui) : patch) })
    const next = {
      ...previous, ui, url: navigationHref(ui), intent,
      id: push ? createNavigationId() : previous.id,
      parentId: profile && push ? previous.id : push ? '' : previous.parentId,
      scroll: intent === 'top' || intent === 'results' ? { x: 0, y: 0 } : previous.scroll,
      panelScroll: profile && push ? 0 : previous.panelScroll,
    }
    persist(next, push ? 'pushState' : 'replaceState')
    currentRef.current = next
    setSnapshot(next)
  }

  function closeProfile() {
    const current = currentRef.current
    if (current.parentId) window.history.back()
    else update({ profileId: '' }, { intent: 'restore' })
  }

  function rememberPanelScroll(y) {
    const current = currentRef.current
    if (!current.ui.profileId) return
    const next = { ...current, panelScroll: y }
    currentRef.current = next
    snapshots.set(next.id, next)
    window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(capture, 120)
  }

  return { state: snapshot.ui, entryId: snapshot.id, panelScroll: snapshot.panelScroll, update, closeProfile, rememberPanelScroll }
}