import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('deployment proxies API before SPA routes and preserves the API prefix', () => {
  assert.equal(config.rewrites[0].source, '/api/:path*')
  assert.match(config.rewrites[0].destination, /^https:\/\/[^/]+\/api\/:path\*$/)
  assert.equal(config.rewrites[1].destination, '/index.html')
})

test('SPA fallback covers account links but excludes API and static asset paths', () => {
  const fallback = new RegExp(`^${config.rewrites[1].source}$`)
  for (const path of ['/verify-student-email', '/reset-password', '/my-bookings']) {
    assert.ok(fallback.test(path), path)
  }
  for (const path of ['/api/accounts/me/', '/api', '/assets/main.js', '/fonts/inter.woff2', '/favicon.svg']) {
    assert.equal(fallback.test(path), false, path)
  }
})

test('API proxy opts out of browser and CDN caching', () => {
  const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]))
  assert.equal(config.headers[0].source, '/api/:path*')
  for (const name of ['Cache-Control', 'CDN-Cache-Control', 'Vercel-CDN-Cache-Control']) {
    assert.match(headers[name], /no-store/)
  }
  assert.equal(headers['x-vercel-enable-rewrite-caching'], '0')
})
