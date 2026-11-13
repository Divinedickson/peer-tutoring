import test from 'node:test'
import assert from 'node:assert/strict'
import { readThemePreference, resolveTheme, saveThemePreference, themePreferenceStorageKey } from './themePreference.js'

function memoryStorage(initial = null) {
  let saved = initial
  return { getItem: (key) => key === themePreferenceStorageKey ? saved : null, setItem: (key, value) => { assert.equal(key, themePreferenceStorageKey); saved = value } }
}

test('explicit appearance choices override the device while system follows device changes', () => {
  assert.equal(resolveTheme('dark', false), 'dark')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('unknown old setting', true), 'dark')
})

test('saved theme choices restore without replacing an absent or invalid setting automatically', () => {
  const storage = memoryStorage('outdated')
  assert.deepEqual(readThemePreference(storage), { preference: 'system', storageAvailable: true })
  assert.equal(storage.getItem(themePreferenceStorageKey), 'outdated')
  assert.equal(saveThemePreference('dark', storage), true)
  assert.equal(readThemePreference(storage).preference, 'dark')
  assert.equal(saveThemePreference('light', storage), true)
  assert.equal(readThemePreference(storage).preference, 'light')
  assert.equal(saveThemePreference('system', storage), true)
  assert.equal(readThemePreference(storage).preference, 'system')
})

test('unavailable preference storage permits device-based appearance with an honest save result', () => {
  const blocked = { getItem() { throw Error('Blocked') }, setItem() { throw Error('Blocked') } }
  assert.deepEqual(readThemePreference(blocked), { preference: 'system', storageAvailable: false })
  assert.equal(saveThemePreference('dark', blocked), false)
})
