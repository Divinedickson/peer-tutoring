import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('deployment proxies API before SPA routes and preserves the API prefix', () => {
  assert.equal(config.rewrites[0].source, '/api/:path(.*)')
  assert.equal(config.rewrites[0].destination, 'https://peer-tutoring-i94q.onrender.com/api/:path')
  assert.equal(config.rewrites[1].destination, '/index.html')
  // A global slash redirect could interfere with API POSTs and Django's URLs.
  assert.equal(config.trailingSlash, undefined)
})

test('API capture retains trailing slashes for directory, auth, and nested action URLs', () => {
  // Exercise the named regex capture from the config, not a segment wildcard.
  const source = config.rewrites[0].source.replace(':path(.*)', '(?<path>.*)')
  const matcher = new RegExp(`^${source}$`)
  for (const path of ['/api/universities', '/api/universities/', '/api/accounts/refresh/',
    '/api/tutoring/bookings/2/cancel/', '/api/']) {
    const match = matcher.exec(path)
    assert.ok(match, path)
    const destination = config.rewrites[0].destination.replace(':path', match.groups.path)
    assert.equal(new URL(destination).pathname, path)
  }
  assert.equal(matcher.test('/apiary/universities/'), false)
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
  assert.equal(config.headers[0].source, config.rewrites[0].source)
  const matcher = new RegExp(`^${config.headers[0].source.replace(':path(.*)', '(.*)')}$`)
  assert.ok(matcher.test('/api/universities/'))
  assert.ok(matcher.test('/api/universities'))
  for (const name of ['Cache-Control', 'CDN-Cache-Control', 'Vercel-CDN-Cache-Control']) {
    assert.match(headers[name], /no-store/)
  }
  assert.equal(headers['x-vercel-enable-rewrite-caching'], '0')
})
