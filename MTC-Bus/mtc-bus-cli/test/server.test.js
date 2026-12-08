import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/server.js'
import { createService } from '../src/api.js'

const svc = createService()
async function withServer(env, fn) {
  const app = createApp(svc, env)
  await new Promise(r => app.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${app.address().port}`
  try { await fn(base) } finally { await new Promise(r => app.close(r)) }
}

test('GET / serves the integrated frontend and its assets', () =>
  withServer({ RATE_LIMIT: '0' }, async base => {
    const home = await fetch(`${base}/`)
    assert.equal(home.status, 200)
    assert.match(home.headers.get('content-type'), /text\/html/)
    assert.match(await home.text(), /MTC — Bus Journey Finder/)

    const script = await fetch(`${base}/js/api.js`)
    assert.equal(script.status, 200)
    assert.match(script.headers.get('content-type'), /javascript/)
  }))

test('GET /api/journey returns time + fare summary', () =>
  withServer({ RATE_LIMIT: '0' }, async base => {
    const r = await fetch(`${base}/api/journey?from=Tambaram&to=Chromepet&time=10:00`)
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type'), /application\/json/)
    const j = await r.json()
    assert.equal(j.ok, true)
    assert.match(j.summary.time, /^\d+ mins?$/)
    assert.match(j.summary.fare, /^₹\d+$/)
  }))

test('POST /api/journey works and validates JSON', () =>
  withServer({ RATE_LIMIT: '0' }, async base => {
    const ok = await fetch(`${base}/api/journey`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Tambaram', to: 'Chromepet', time: '10:00', concession: 'women_free' })
    })
    const j = await ok.json()
    assert.equal(j.summary.fareRs, 0)
    const bad = await fetch(`${base}/api/journey`, { method: 'POST', body: '{nope' })
    assert.equal(bad.status, 400)
    const long = await fetch(`${base}/api/journey`, { method: 'POST', body: JSON.stringify({ from: 'x'.repeat(500), to: 'Broadway' }) })
    assert.equal(long.status, 400)
  }))

test('error status codes', () =>
  withServer({ RATE_LIMIT: '0' }, async base => {
    assert.equal((await fetch(`${base}/api/journey?from=Tambaram`)).status, 400)
    assert.equal((await fetch(`${base}/api/journey?from=Tambaram&to=Broadway&time=99:99`)).status, 400)
    assert.equal((await fetch(`${base}/api/journey?from=qqzzxx&to=Broadway`)).status, 404)
    assert.equal((await fetch(`${base}/api/journey?from=Tambaram&to=Broadway&limit=500`)).status, 400)
    assert.equal((await fetch(`${base}/nope`)).status, 404)
    assert.equal((await fetch(`${base}/api/stops`)).status, 400)
    assert.equal((await fetch(`${base}/api/stops?q=pondy`)).status, 200)
    assert.equal((await fetch(`${base}/health`)).status, 200)
  }))

test('rate limiting returns 429 with Retry-After', () =>
  withServer({ RATE_LIMIT: '3' }, async base => {
    const codes = []
    for (let i = 0; i < 5; i++) codes.push((await fetch(`${base}/api/stops?q=pondy`)).status)
    assert.deepEqual(codes, [200, 200, 200, 429, 429])
    const r = await fetch(`${base}/api/stops?q=pondy`)
    assert.ok(Number(r.headers.get('retry-after')) > 0)
  }))

test('API key is enforced when API_KEY is set', () =>
  withServer({ RATE_LIMIT: '0', API_KEY: 's3cret' }, async base => {
    assert.equal((await fetch(`${base}/api/stops?q=pondy`)).status, 401)
    assert.equal((await fetch(`${base}/api/stops?q=pondy`, { headers: { 'X-API-Key': 'wrong!' } })).status, 401)
    assert.equal((await fetch(`${base}/api/stops?q=pondy`, { headers: { 'X-API-Key': 's3cret' } })).status, 200)
  }))

test('CORS preflight', () =>
  withServer({ RATE_LIMIT: '0' }, async base => {
    const r = await fetch(`${base}/api/journey`, { method: 'OPTIONS' })
    assert.equal(r.status, 204)
    assert.equal(r.headers.get('access-control-allow-origin'), '*')
  }))
