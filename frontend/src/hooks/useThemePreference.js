import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { normalizeThemePreference, readThemePreference, resolveTheme, saveThemePreference, themeBackgrounds, themeChromeColors, themePreferenceStorageKey } from '../utils/themePreference.js'

function subscribeToDeviceTheme(callback) {
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', callback)
  return () => media.removeEventListener('change', callback)
}
const deviceIsDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

export default function useThemePreference() {
  const [initial] = useState(readThemePreference)
  const [preference, setPreference] = useState(initial.preference)
  const [storageAvailable, setStorageAvailable] = useState(initial.storageAvailable)
  const systemDark = useSyncExternalStore(subscribeToDeviceTheme, deviceIsDark, () => false)
  const resolved = resolveTheme(preference, systemDark)

  useEffect(() => {
    function handleStorage(event) {
      if (event.key !== themePreferenceStorageKey && event.key !== null) return
      setPreference(normalizeThemePreference(event.newValue))
    }
    window.addEventListener('storage', handleStorage)
    return () => window.removeEventListener('storage', handleStorage)
  }, [])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolved
    root.style.colorScheme = resolved
    root.style.backgroundColor = themeBackgrounds[resolved]
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeChromeColors[resolved])
  }, [resolved])

  function changePreference(value) {
    const next = normalizeThemePreference(value)
    setPreference(next)
    setStorageAvailable(saveThemePreference(next))
  }

  return { preference, resolved, storageAvailable, changePreference }
}
