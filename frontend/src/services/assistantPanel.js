import { assistantApi } from './assistantApi.js'

export function createAssistantPanel(api = assistantApi) {
  const initial = () => ({ question: '', messages: [], error: '', pending: false, failed: null })
  let state = initial(), active = false, controller, sequence = 0
  const listeners = new Set()
  function update(patch) {
    state = { ...state, ...patch }
    listeners.forEach((listener) => listener())
  }
  async function send(retry = false) {
    if (!active || state.pending || (!retry && (state.failed || !state.question.trim()))) return
    const message = retry ? state.failed : state.question.trim()
    if (!message) return
    const request = new AbortController()
    controller = request
    update({ pending: true, error: '', failed: null, question: '',
      messages: retry ? state.messages : [...state.messages, { id: ++sequence, role: 'student', text: message }] })
    try {
      const reply = await api.ask(message, request.signal)
      if (active && !request.signal.aborted) update({ messages: [...state.messages, { id: ++sequence, role: 'assistant', text: reply }] })
    } catch {
      if (active && !request.signal.aborted) update({ failed: message, error: 'Could not get a reply. Check your connection or sign-in, then retry.' })
    } finally {
      if (active && !request.signal.aborted) update({ pending: false })
    }
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    start: () => { active = true },
    stop: () => { active = false; controller?.abort(); update(initial()) },
    setQuestion: (question) => { if (!state.pending && !state.failed) update({ question }) },
    send: () => send(), retry: () => send(true),
  }
}
