import { tutoringApi, TutoringApiError } from './tutoringApi.js'

const emptyDraft = () => ({ course: '', grade: '', supporting_explanation: '' })

export function applicationPayload(draft, courses, applications) {
  const course = Number(draft.course)
  const fields = {}
  if (!Number.isSafeInteger(course) || !courses.some((item) => item.id === course)) fields.course = 'Choose a course from your university.'
  else if (applications.some((item) => item.course === course)) fields.course = 'You already applied for this course. Review its status below.'
  if (!['B+', 'A-', 'A', 'A+'].includes(draft.grade)) fields.grade = 'Choose B+, A-, A, or A+.'
  if (!draft.supporting_explanation.trim()) fields.supporting_explanation = 'Explain your course experience for the admin reviewer.'
  if (Object.keys(fields).length) throw new TutoringApiError('validation', 'Check the highlighted application fields.', fields)
  return { course, grade: draft.grade, supporting_explanation: draft.supporting_explanation.trim() }
}

export function createTutorApplications(userId, api = tutoringApi) {
  const initial = () => ({ phase: 'loading', courses: [], applications: [], university: null,
    draft: emptyDraft(), error: null, submitting: false, lastSubmission: null })
  let state = initial(), active = false, loading = null, submitting = null
  const listeners = new Set()
  function update(patch) { state = { ...state, ...patch }; listeners.forEach((listener) => listener()) }
  async function load() {
    loading?.abort()
    const controller = new AbortController()
    loading = controller
    update({ phase: 'loading', courses: [], applications: [], university: null, error: null })
    try {
      const result = await api.applicationForm(userId, controller.signal)
      if (active && !controller.signal.aborted) update({ ...result, phase: 'ready' })
    } catch (error) {
      if (active && !controller.signal.aborted) update({ phase: 'error', error })
    }
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    start: () => { active = true; return load() },
    stop: () => { active = false; loading?.abort(); submitting?.abort(); update(initial()) },
    refresh: () => active && !state.submitting ? load() : Promise.resolve(),
    change: (field, value) => {
      if (active && !state.submitting && Object.hasOwn(state.draft, field)) update({ draft: { ...state.draft, [field]: value } })
    },
    submit: async () => {
      if (!active || state.phase !== 'ready' || state.submitting) return
      let payload
      try { payload = applicationPayload(state.draft, state.courses, state.applications) }
      catch (error) { update({ error }); return }
      const controller = new AbortController()
      submitting = controller
      update({ submitting: true, error: null, lastSubmission: null })
      try {
        const saved = await api.applyToCourse(userId, payload, controller.signal)
        if (!active || controller.signal.aborted) return
        update({ lastSubmission: saved, draft: emptyDraft() })
        await load()
      } catch (error) {
        if (active && !controller.signal.aborted) update({ error })
      } finally {
        if (active && !controller.signal.aborted) update({ submitting: false })
      }
    },
  }
}
