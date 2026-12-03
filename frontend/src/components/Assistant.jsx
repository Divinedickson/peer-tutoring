import { assistantAccess, handleAssistantEnter } from '../utils/assistantAccess.js'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createAssistantPanel } from '../services/assistantPanel.js'
import './StudentAccount.css'
import './Assistant.css'

export function AssistantForm({ state, onQuestionChange, onSend, onRetry, open = true }) {
  const id = useId()
  const transcript = useRef(null)
  const following = useRef(true)
  const [showJump, setShowJump] = useState(false)
  function jump() {
    const list = transcript.current
    if (list) list.scrollTop = list.scrollHeight
    following.current = true
    setShowJump(false)
  }
  useLayoutEffect(() => {
    const list = transcript.current
    if (open && following.current && list) list.scrollTop = list.scrollHeight
  }, [state.messages, state.pending, state.error, open])
  const blocked = state.pending || Boolean(state.failed)
  return <div className="assistant-chat">
    <div className="assistant-messages" ref={transcript} onScroll={() => {
      const list = transcript.current
      following.current = list.scrollHeight - list.scrollTop - list.clientHeight < 64
      setShowJump(!following.current)
    }} role="log" aria-label="Conversation" aria-live="polite" tabIndex={0}>
      {!state.messages.length && <div className="assistant-welcome"><div className="assistant-message assistant-message-assistant"><p>Hi! I can help you find tutoring sessions, learn how to book, or learn how to become a tutor.</p></div>
        <h3>Try asking</h3>
        <div className="assistant-starters">{['What tutoring sessions are available?', 'Find a Python tutor', 'How do I book a session?'].map((question) =>
          <button className="application-secondary" type="button" key={question} onClick={() => { onQuestionChange(question); onSend() }}>{question}</button>)}</div>
      </div>}
      {state.messages.map((message) => <div key={message.id} className={`assistant-message assistant-message-${message.role}`}>
        <span>{message.role === 'student' ? 'You' : 'StudyCircle Assistant'}</span><p>{message.text}</p>
      </div>)}
    </div>
    {showJump && <button className="assistant-jump application-secondary" type="button" onClick={jump}>Jump to latest</button>}
    {state.pending && <p className="assistant-waiting" role="status">Assistant is thinking...</p>}
    {state.error && <div className="assistant-feedback"><p className="student-account-error" role="alert">{state.error}</p><button className="application-secondary" type="button" onClick={onRetry} disabled={state.pending}>Retry reply</button></div>}
    <form className="assistant-composer" onSubmit={(event) => { event.preventDefault(); if (!blocked && state.question.trim()) onSend() }}>
      <label className="assistant-sr-only" htmlFor={id}>Your question</label>
      <div><textarea id={id} rows={2} required value={state.question} disabled={blocked} placeholder="Ask about StudyCircle&#8230;"
        aria-describedby={`${id}-hint`} onKeyDown={(event) => handleAssistantEnter(event, blocked, state.question, onSend)} onChange={(event) => onQuestionChange(event.target.value)} />
      <button className="application-primary assistant-send" type="submit" aria-label={state.pending ? 'Sending message' : 'Send message'} disabled={blocked || !state.question.trim()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 7-7 7 7M12 5v15" /></svg>
        <span>{state.pending ? 'Sending' : 'Send'}</span>
      </button></div>
      <small id={`${id}-hint`}>Enter to send &middot; Shift+Enter for a new line</small>
    </form>
  </div>
}

export default function Assistant({ auth, onSignIn, legacyRoute = false, onLegacyHandled }) {
  const [panel] = useState(() => createAssistantPanel())
  const [state, setState] = useState(panel.getSnapshot)
  const [open, setOpen] = useState(legacyRoute)
  const [footerVisible, setFooterVisible] = useState(true)
  const [previousLegacyRoute, setPreviousLegacyRoute] = useState(legacyRoute)
  if (previousLegacyRoute !== legacyRoute) {
    setPreviousLegacyRoute(legacyRoute)
    if (legacyRoute) setOpen(true)
  }
  const launcher = useRef(null)
  const dialog = useRef(null)
  const closeButton = useRef(null)
  const id = useId()
  const access = assistantAccess(auth)
  useEffect(() => {
    if (access !== 'allowed') return
    const footer = document.querySelector('.site-footer')
    if (!footer) return
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => setFooterVisible(entry.isIntersecting), { rootMargin: '100px 0px' })
    observer.observe(footer)
    return () => observer.disconnect()
  }, [access])
  useEffect(() => {
    if (!legacyRoute || access === 'checking') return
    if (access === 'signin') onSignIn()
    else onLegacyHandled()
  }, [access, legacyRoute, onSignIn, onLegacyHandled])
  useEffect(() => {
    if (access !== 'allowed') return
    const unsubscribe = panel.subscribe(() => setState(panel.getSnapshot()))
    panel.start()
    return () => { unsubscribe(); panel.stop() }
  }, [panel, access])
  useEffect(() => {
    if (!open || access !== 'allowed' || !dialog.current) return
    const siblings = [...dialog.current.parentElement.children].filter((element) => element !== dialog.current && !element.classList.contains('assistant-backdrop'))
    const returnFocus = launcher.current
    const priorInert = siblings.map((element) => element.inert)
    siblings.forEach((element) => { element.inert = true })
    const keepFocus = (event) => { if (!dialog.current?.contains(event.target)) closeButton.current?.focus({ preventScroll: true }) }
    document.addEventListener('focusin', keepFocus)
    closeButton.current?.focus({ preventScroll: true })
    function viewportChanged() {
      const viewport = window.visualViewport
      if (!dialog.current || !viewport) return
      dialog.current.style.setProperty('--chat-height', `${viewport.height}px`)
      dialog.current.style.setProperty('--chat-top', `${viewport.offsetTop}px`)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    viewportChanged()
    window.visualViewport?.addEventListener('resize', viewportChanged)
    window.visualViewport?.addEventListener('scroll', viewportChanged)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('focusin', keepFocus)
      siblings.forEach((element, index) => { element.inert = priorInert[index] })
      returnFocus?.focus({ preventScroll: true })
      window.visualViewport?.removeEventListener('resize', viewportChanged)
      window.visualViewport?.removeEventListener('scroll', viewportChanged)
    }
  }, [open, access])
  function close() {
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const escape = (event) => { if (event.key === 'Escape') { event.preventDefault(); setOpen(false) } }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [open])
  if (access !== 'allowed') return null
  return <>
    <div className="assistant-launcher-slot" data-docked={footerVisible || undefined}>
    <button ref={launcher} className="assistant-launcher application-primary" type="button" aria-label="Open StudyCircle Assistant"
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(true)}>Ask Assistant</button>
    </div>
    <div className="assistant-backdrop" hidden={!open} aria-hidden="true" onClick={close} />
    <section ref={dialog} id={id} className="assistant-floating" role="dialog" aria-modal="true" aria-label="StudyCircle Assistant" hidden={!open}
      onKeyDown={(event) => {
        if (event.key !== 'Tab') return
        const controls = [...dialog.current.querySelectorAll('button:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
        const first = controls[0], last = controls.at(-1)
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
      }}>
      <header className="assistant-panel-heading"><span className="assistant-brand-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><path d="m3 9 9-4 9 4-9 4-9-4Z" /><path d="M7 11v5c3 2 7 2 10 0v-5M21 9v6" /></svg></span><h2>StudyCircle Assistant</h2><button ref={closeButton} className="application-secondary assistant-close" type="button" aria-label="Close StudyCircle Assistant" onClick={close}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></header>
      <AssistantForm state={state} onQuestionChange={panel.setQuestion} onSend={panel.send} onRetry={panel.retry} open={open} />
    </section>
  </>
}
