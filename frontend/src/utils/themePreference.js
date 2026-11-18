export const themePreferenceStorageKey = 'studycircle.theme-preference.v1'
export const themeBackgrounds = { light: '#f7f7fc', dark: '#15131d' }
export const themeChromeColors = { light: '#6545c1', dark: '#201d2b' }

export function normalizeThemePreference(value) {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function resolveTheme(preference, systemDark) {
  const normalized = normalizeThemePreference(preference)
  return normalized === 'system' ? systemDark ? 'dark' : 'light' : normalized
}

export function readThemePreference(storage) {
  try {
    return { preference: normalizeThemePreference((storage || window.localStorage).getItem(themePreferenceStorageKey)), storageAvailable: true }
  } catch { return { preference: 'system', storageAvailable: false } }
}

export function saveThemePreference(value, storage) {
  try {
    ;(storage || window.localStorage).setItem(themePreferenceStorageKey, normalizeThemePreference(value))
    return true
  } catch { return false }
}
