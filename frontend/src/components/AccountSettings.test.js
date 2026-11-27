import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { parseNavigation, safeSignInReturn } from '../utils/navigation.js'

test('Account Settings route and restored-auth states expose a clearly labeled deletion entry', async () => {
  assert.equal(parseNavigation('/account-settings').activePage, 'settings')
  assert.equal(safeSignInReturn('/account-settings'), '/account-settings')
  const server = await createServer({ server: { middlewareMode: true, watch: null }, appType: 'custom' })
  try {
    const { default: Settings } = await server.ssrLoadModule('/src/components/AccountSettings.jsx')
    const render = (auth) => renderToStaticMarkup(createElement(Settings, { auth, signInHref: '/sign-in' }))
    assert.match(render({ phase: 'checking', user: null }), /Checking your sign-in/)
    assert.doesNotMatch(render({ phase: 'checking', user: null }), /Delete account/)
    assert.match(render({ phase: 'anonymous', user: null }), /Sign in to manage/)
    assert.match(render({ phase: 'authenticated', user: { id: 7 } }), /Delete account/)
    assert.match(render({ phase: 'authenticated', user: { id: 7 } }), /cannot be undone/)
  } finally { await server.close() }
})
