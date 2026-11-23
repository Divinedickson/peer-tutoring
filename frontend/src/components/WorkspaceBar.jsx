import { useEffect, useState, useSyncExternalStore } from 'react'
import { createWorkspaceAccess, isTutoringPage, watchWorkspaceAccess } from '../services/workspaceAccess.js'
import AppLink from './AppLink.jsx'
import './Workspace.css'

export default function WorkspaceBar({ userId, activePage, hrefForPage, onNavigate, onAccess }) {
  const [access] = useState(() => createWorkspaceAccess(userId))
  const state = useSyncExternalStore(access.subscribe, access.getSnapshot)
  useEffect(() => {
    access.start()
    const stopWatching = watchWorkspaceAccess(access, userId)
    return () => { stopWatching(); access.stop() }
  }, [access, userId])
  useEffect(() => { onAccess({ userId, approved: state.approved }) }, [state.approved, userId, onAccess])
  const tutoring = isTutoringPage(activePage)
  return <aside className="workspace-bar" aria-label="Your workspace">
    <nav className="workspace-switch" aria-label="Learning or Tutoring">
      <AppLink href={hrefForPage('tutors')} aria-current={!tutoring ? 'page' : undefined} onNavigate={() => onNavigate('tutors')}>Learning</AppLink>
      {state.approved ? <AppLink href={hrefForPage('tutoring')} aria-current={tutoring ? 'page' : undefined} onNavigate={() => onNavigate('tutoring')}>Tutoring</AppLink> : <span aria-disabled="true">Tutoring</span>}
    </nav>
    <div className="workspace-status" role="status">{state.phase === 'loading' ? 'Checking tutor approval...' : state.phase === 'error' ? 'Tutor access could not be confirmed. Check your school details or try again.' : state.pending ? `${state.pending} tutor application${state.pending === 1 ? '' : 's'} pending review.` : state.approved ? 'You can learn and tutor approved courses.' : 'Want to share what you know? Apply to become a tutor.'}</div>
    <div className="workspace-actions"><AppLink href={hrefForPage(state.phase === 'error' ? 'student' : 'teach')} onNavigate={() => onNavigate(state.phase === 'error' ? 'student' : 'teach')}>{state.phase === 'error' ? 'School details' : 'Tutor applications'}</AppLink>{state.phase === 'error' && <button type="button" className="application-secondary" onClick={access.refresh}>Try again</button>}</div>
  </aside>
}
