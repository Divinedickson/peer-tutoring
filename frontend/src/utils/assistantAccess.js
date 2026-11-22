export function assistantAccess(auth) {
  return auth.phase === 'checking' ? 'checking' : auth.phase === 'authenticated' && auth.user ? 'allowed' : 'signin'
}


export function handleAssistantEnter(event, blocked, question, onSend) {
  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent?.isComposing) return
  event.preventDefault()
  if (!blocked && question.trim()) onSend()
}
