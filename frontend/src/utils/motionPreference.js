export const motionPreferenceStorageKey = 'studycircle.motion-preference.v1'

export function normalizeMotionPreference(value) {
  return value === 'reduce' ? 'reduce' : 'system'
}

export function loadMotionPreference() {
  try { return normalizeMotionPreference(window.localStorage.getItem(motionPreferenceStorageKey)) }
  catch { return 'system' }
}

export function saveMotionPreference(value) {
  try {
    window.localStorage.setItem(motionPreferenceStorageKey, normalizeMotionPreference(value))
    return true
  } catch { return false }
}