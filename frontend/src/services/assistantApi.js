class AssistantRequestError extends Error {}

import { authClient } from './authClient.js'

export function createAssistantApi({ fetchImpl = (...args) => fetch(...args), auth = authClient, timeoutMs = 12000 } = {}) {
  return {
    async ask(message, signal, context) {
      const controller = new AbortController()
      const abort = () => controller.abort()
      if (signal?.aborted) throw new Error('Request cancelled.')
      signal?.addEventListener('abort', abort, { once: true })
      const timer = setTimeout(abort, timeoutMs)
      try {
        const userId = auth.getSnapshot().user?.id
        if (!userId) throw new AssistantRequestError('Please sign in again to ask the Assistant.')
        const token = await auth.getAccessToken()
        const checkAccount = () => {
          if (auth.getSnapshot().user?.id !== userId || controller.signal.aborted) throw new Error('Account changed.')
        }
        checkAccount()
        // Same-origin /api requests use the existing Vite Django proxy locally.
        // Every assistant request requires the existing JWT.
        const response = await fetchImpl('/api/assistant/chat/', {
          method: 'POST', mode: 'same-origin', credentials: 'same-origin',
          cache: 'no-store', redirect: 'error', signal: controller.signal,
          headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ message, ...(context ? { context } : {}) }),
        })
        checkAccount()
        if (response.status === 401) throw new AssistantRequestError('Please sign in again to ask the Assistant.')
        if (response.status === 403) throw new AssistantRequestError('Check your student school details and verify your school email before searching for sessions.')
        if (response.status === 429) throw new AssistantRequestError('Please wait a moment before sending another question.')
        const data = await response.json()
        checkAccount()
        if (!response.ok) throw new Error('Could not send your question. Please try again.')
        if (typeof data?.reply !== 'string' || !data.reply.trim()) throw new Error('Invalid reply.')
        if (!context) return data.reply
        const ids = data.context?.candidate_course_ids
        if (ids !== undefined && (!Array.isArray(ids) || ids.length > 10 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0))) throw new Error('Invalid search context.')
        const sessionIds = data.context?.displayed_session_ids
        if (sessionIds !== undefined && (!Array.isArray(sessionIds) || sessionIds.length > 3 ||
          sessionIds.some((id) => !Number.isSafeInteger(id) || id <= 0) || new Set(sessionIds).size !== sessionIds.length)) throw new Error('Invalid session references.')
        const awaitingSession = data.context?.awaiting_session_reference
        if (awaitingSession !== undefined && typeof awaitingSession !== 'boolean') throw new Error('Invalid session clarification.')
        const date = data.context?.date
        if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))) throw new Error('Invalid search date.')
        const awaiting = data.context?.awaiting_course_name
        const unknown = data.context?.unknown_course
        if (awaiting !== undefined && typeof awaiting !== 'boolean') throw new Error('Invalid clarification state.')
        if (unknown !== undefined && (typeof unknown !== 'string' || unknown.length > 100)) throw new Error('Invalid course name.')
        const search = {}
        if (data.context?.guidance_topic !== undefined) {
          if (!['booking', 'meeting', 'attendance', 'tutor_application'].includes(data.context.guidance_topic)) throw new Error('Invalid guidance context.')
          search.guidance_topic = data.context.guidance_topic
        }
        for (const field of ['time_from', 'time_until']) {
          const value = data.context?.[field]
          if (value !== undefined) {
            if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Invalid time preference.')
            search[field] = value
          }
        }
        if (data.context?.last_question !== undefined) {
          if (typeof data.context.last_question !== 'string' || data.context.last_question.length > 400) throw new Error('Invalid question context.')
          search.last_question = data.context.last_question
        }
        if (data.context?.search_active !== undefined) {
          if (typeof data.context.search_active !== 'boolean') throw new Error('Invalid search state.')
          search.search_active = data.context.search_active
        }
        if (data.context?.broad_search !== undefined) {
          if (typeof data.context.broad_search !== 'boolean') throw new Error('Invalid search scope.')
          search.broad_search = data.context.broad_search
        }
        return { reply: data.reply, context: { candidate_course_ids: ids || [], displayed_session_ids: sessionIds || [],
          ...(awaitingSession ? { awaiting_session_reference: true } : {}), timezone: context.timezone, ...(date ? { date } : {}),
          ...(awaiting ? { awaiting_course_name: true } : {}), ...(unknown ? { unknown_course: unknown } : {}), ...search } }
      } catch (error) {
        if (error instanceof AssistantRequestError) throw error
        if (error.code === 'expired') throw new AssistantRequestError('Please sign in again to ask the Assistant.', { cause: error })
        throw new Error('Could not get a reply. Check your connection and try again.', { cause: error })
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
      }
    },
  }
}

export const assistantApi = createAssistantApi()
