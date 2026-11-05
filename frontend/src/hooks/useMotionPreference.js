import { useEffect, useLayoutEffect, useState } from 'react'
import { loadMotionPreference, motionPreferenceStorageKey, normalizeMotionPreference, saveMotionPreference } from '../utils/motionPreference.js'

export default function useMotionPreference() {
  const [preference, setPreference] = useState(loadMotionPreference)
  const [systemReduced, setSystemReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [storageAvailable, setStorageAvailable] = useState(true)
  const reduced = preference === 'reduce' || systemReduced

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    function handleDeviceChange(event) { setSystemReduced(event.matches) }
    function handleStorage(event) {
      if (event.key !== motionPreferenceStorageKey && event.key !== null) return
      setPreference(normalizeMotionPreference(event.newValue))
    }
    media.addEventListener('change', handleDeviceChange)
    window.addEventListener('storage', handleStorage)
    return () => {
      media.removeEventListener('change', handleDeviceChange)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    const previous = root.getAttribute('data-reduced-motion')
    if (reduced) root.setAttribute('data-reduced-motion', 'true')
    else root.removeAttribute('data-reduced-motion')
    return () => {
      if (previous === null) root.removeAttribute('data-reduced-motion')
      else root.setAttribute('data-reduced-motion', previous)
    }
  }, [reduced])

  function changePreference(value) {
    const next = normalizeMotionPreference(value)
    setPreference(next)
    setStorageAvailable(saveMotionPreference(next))
  }

  return { preference, systemReduced, storageAvailable, changePreference }
}