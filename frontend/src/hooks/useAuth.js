import { useEffect, useSyncExternalStore } from 'react'
import { authClient, authEventName } from '../services/authClient.js'

export default function useAuth() {
  const snapshot = useSyncExternalStore(authClient.subscribe, authClient.getSnapshot)

  useEffect(() => {
    authClient.initialize()
    const check = () => { if (!document.hidden) authClient.refreshIfNeeded() }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('studycircle-account') : null
    const publish = (event) => channel?.postMessage({ type: event.detail.type })
    if (channel) channel.onmessage = (event) => {
      if (event.data?.type === 'signed-in' || event.data?.type === 'signed-out') authClient.receiveAccountChange(event.data.type)
    }
    window.addEventListener(authEventName, publish)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener(authEventName, publish)
      channel?.close()
    }
  }, [])

  return { ...snapshot, signIn: authClient.signIn, signOut: authClient.signOut, retry: authClient.restore }
}
