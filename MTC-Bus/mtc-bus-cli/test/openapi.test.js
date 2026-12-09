import test from 'node:test'
import assert from 'node:assert/strict'
import { createApp } from '../src/server.js'
import { createService, CATEGORIES, CONCESSIONS } from '../src/api.js'
import { buildOpenApi, swaggerHtml } from '../src/openapi.js'

const svc = createService()
const spec = buildOpenApi()

// ---------- tiny OpenAPI-subset schema validator (no dependencies) ----------
function resolve(schema) {
  if (schema && schema.$ref) {
    const name = schema.$ref.replace('#/components/schemas/', '')
    assert.ok(spec.components.schemas[name], `unresolved $ref ${schema.$ref}`)
    return spec.components.schemas[name]
  }
  return schema
}
function validate(schema, value, at = '$') {
  schema = resolve(schema)
  const errors = []
  if (value === null) {
    if (!schema.nullable) errors.push(`${at}: null is not allowed`)
    return errors
  }
  if (schema.oneOf) {
    const ok = schema.oneOf.some(s => validate(s, value, at).length === 0)
    if (!ok) errors.push(`${at}: matches none of the oneOf schemas (${JSON.stringify(value).slice(0, 80)}…)`)
    return errors
  }
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} not in enum [${schema.enum}]`)
  const t = schema.type
  if (t === 'string' && typeof value !== 'string') errors.push(`${at}: expected string, got ${typeof value}`)
  if (t === 'boolean' && typeof value !== 'boolean') errors.push(`${at}: expected boolean, got ${typeof value}`)
  if (t === 'number' && typeof value !== 'number') errors.push(`${at}: expected number, got ${typeof value}`)
  if (t === 'integer' && !Number.isInteger(value)) errors.push(`${at}: expected integer, got ${JSON.stringify(value)}`)
  if (t === 'array') {
    if (!Array.isArray(value)) errors.push(`${at}: expected array`)
    else if (schema.items) value.forEach((v, i) => errors.push(...validate(schema.items, v, `${at}[${i}]`)))
  }
  if (t === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return [...errors, `${at}: expected object`]
    for (const k of schema.required || []) if (!(k in value)) errors.push(`${at}: missing required "${k}"`)
    const props = schema.properties || {}
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errors.push(...validate(props[k], v, `${at}.${k}`))
      else if (schema.properties && schema.additionalProperties !== true) errors.push(`${at}: undocumented field "${k}"`)
    }
  }
  return errors
}

const responseSchema = (path, method, status) => {
  const r = spec.paths[path]?.[method]?.responses?.[status]
  assert.ok(r, `${method.toUpperCase()} ${path} does not document HTTP ${status}`)
  return r.content?.['application/json']?.schema
}

async function withServer(env, fn) {
  const app = createApp(svc, { RATE_LIMIT: '0', ...env })
  await new Promise(r => app.listen(0, '127.0.0.1', r))
  try { await fn(`http://127.0.0.1:${app.address().port}`) } finally { await new Promise(r => app.close(r)) }
}

async function check(base, path, method, status, init) {
  const res = await fetch(base + path, init)
  assert.equal(res.status, status, `${path} -> ${res.status}`)
  const body = await res.json()
  const problems = validate(responseSchema(path.split('?')[0], method, status), body)
  assert.deepEqual(problems, [], `${method.toUpperCase()} ${path} (${status}) breaks the documented schema:\n  ` + problems.slice(0, 8).join('\n  '))
  return body
}

// ---------- tests ----------
test('spec is structurally sound: every $ref resolves, every operation has responses', () => {
  const refs = JSON.stringify(spec).match(/#\/components\/[a-zA-Z]+\/[A-Za-z0-9_.-]+/g) || []
  for (const r of new Set(refs)) {
    const [, , group, name] = r.split('/')
    assert.ok(spec.components[group]?.[name], `broken reference ${r}`)
  }
  assert.equal(spec.openapi, '3.0.3')
  for (const [p, ops] of Object.entries(spec.paths))
    for (const [m, op] of Object.entries(ops)) {
      assert.ok(op.operationId && op.summary && op.responses, `${m} ${p} needs operationId, summary, responses`)
      for (const prm of op.parameters || []) assert.ok(prm.name && prm.in && prm.schema, `${p}: bad parameter`)
    }
  const ids = Object.values(spec.paths).flatMap(o => Object.values(o).map(x => x.operationId))
  assert.equal(new Set(ids).size, ids.length, 'operationIds must be unique')
})

test('enums in the docs are the same lists the code validates against', () => {
  const params = spec.paths['/api/journey'].get.parameters
  assert.deepEqual(params.find(p => p.name === 'category').schema.enum, CATEGORIES)
  assert.deepEqual(params.find(p => p.name === 'concession').schema.enum, CONCESSIONS)
})

test('every example in the spec validates against its own schema', () => {
  let n = 0
  for (const [p, ops] of Object.entries(spec.paths))
    for (const [m, op] of Object.entries(ops))
      for (const [status, r] of Object.entries(op.responses)) {
        const c = r.content?.['application/json']
        if (!c?.example) continue
        n++
        assert.deepEqual(validate(c.schema, c.example), [], `${m} ${p} ${status} example`)
      }
  assert.ok(n >= 7, `expected several examples, found ${n}`)
})

test('real GET /api/journey responses match the schema (direct, transfer, concession)', () =>
  withServer({}, async base => {
    const direct = await check(base, '/api/journey?from=Tambaram&to=Chromepet&time=10:00', 'get', 200)
    assert.equal(direct.summary.changes, 0)
    const transfer = await check(base, '/api/journey?from=T%20Nagar&to=Guindy&time=18:30&limit=5', 'get', 200)
    assert.ok(transfer.options.length >= 1)
    const types = new Set(transfer.options.flatMap(o => o.legs.map(l => l.type)))
    assert.ok(types.has('bus'))
    const free = await check(base, '/api/journey?from=Tambaram&to=Chromepet&time=10:00&concession=women_free', 'get', 200)
    assert.equal(free.summary.fareRs, 0)
  }))

test('real POST /api/journey response matches the schema', () =>
  withServer({}, async base => {
    await check(base, '/api/journey', 'post', 200, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Koyambedu', to: 'Adyar', time: '08:00', limit: 2 })
    })
  }))

test('real error responses match the documented Error schema and documented status codes', () =>
  withServer({}, async base => {
    await check(base, '/api/journey?from=Tambaram', 'get', 400)                                   // MISSING_PARAM
    await check(base, '/api/journey?from=Tambaram&to=Broadway&time=99:99', 'get', 400)            // BAD_TIME
    await check(base, '/api/journey?from=Broadway&to=Broadway', 'get', 400)                       // SAME_PLACE
    await check(base, '/api/journey?from=Tambaram&to=Broadway&category=rocket', 'get', 400)       // BAD_CATEGORY
    const noPlace = await check(base, '/api/journey?from=qqzzxx&to=Broadway', 'get', 404)         // NO_PLACE
    assert.equal(noPlace.which, 'from')
    const noRoute = await check(base, '/api/journey?from=Broadway&to=Adyar&time=23:30', 'get', 404) // NO_ROUTE (+ extra fields)
    assert.equal(noRoute.error, 'NO_ROUTE')
    await check(base, '/api/stops', 'get', 400)
  }))

test('real /api/stops, /api/routes, /health responses match the schema', () =>
  withServer({}, async base => {
    const s = await check(base, '/api/stops?q=pondy', 'get', 200)
    assert.ok(s.count >= 1)
    await check(base, '/api/stops?q=zzzzqqqq', 'get', 200)  // empty list is still valid
    const r = await check(base, '/api/routes?q=70', 'get', 200)
    assert.ok(r.count >= 1)
    const route = await check(base, '/api/routes?q=242%20CT8', 'get', 200)
    const variant = route.routes[0].variants[0]
    assert.deepEqual(variant.fareByType, { ordinary: 8, express: 12, deluxe: 17, ac: 20 })
    const fare = await check(
      base,
      `/api/route-fare?routeId=${variant.routeId}&fromIndex=0&toIndex=${variant.stopNames.length - 1}&category=ordinary`,
      'get',
      200
    )
    assert.equal(fare.route, '242 CT8')
    assert.equal(fare.fareRs, 8)
    const timetable = await check(
      base,
      '/api/timetable?from=Perambur%20Bus%20Terminus&to=Island%20ground%20Terminus&time=09:00',
      'get',
      200
    )
    assert.ok(timetable.trips.some(trip => trip.route === '242 CT8' && trip.departure === '09:01'))
    await check(base, '/api/timetable?from=Perambur&time=99:99', 'get', 400)
    const deluxeRoute = await check(base, '/api/routes?q=D70CT', 'get', 200)
    const routeMap = await check(
      base,
      `/api/route-map?routeId=${deluxeRoute.routes[0].variants[0].routeId}`,
      'get',
      200
    )
    assert.equal(routeMap.category, 'deluxe')
    assert.ok(routeMap.stops.length > 1)
    await check(base, '/api/route-map?routeId=-1', 'get', 400)
    await check(base, '/api/route-fare?routeId=0&fromIndex=0&toIndex=0&category=ordinary', 'get', 400)
    await check(base, '/health', 'get', 200)
  }))

test('429 and 401 match the documented schemas', async () => {
  await withServer({ RATE_LIMIT: '1' }, async base => {
    await fetch(`${base}/api/stops?q=pondy`)
    await check(base, '/api/stops?q=pondy', 'get', 429)
  })
  await withServer({ API_KEY: 'k3y' }, async base => {
    await check(base, '/api/stops?q=pondy', 'get', 401)
  })
})

test('/openapi.json and /docs are served, public, and consistent', async () => {
  await withServer({}, async base => {
    const j = await (await fetch(`${base}/openapi.json`)).json()
    assert.deepEqual(j, JSON.parse(JSON.stringify(buildOpenApi())))
    const d = await fetch(`${base}/docs`)
    assert.equal(d.status, 200)
    assert.match(d.headers.get('content-type'), /text\/html/)
    const html = await d.text()
    assert.match(html, /swagger-ui-bundle\.js/)
    assert.match(html, /url: '\/openapi\.json'/)
    assert.equal(html, swaggerHtml())
    assert.equal((await fetch(`${base}/docs/`)).status, 200) // trailing slash
  })
  // with an API key set, docs stay readable but the API does not
  await withServer({ API_KEY: 'k3y', PUBLIC_URL: 'https://example.onrender.com/' }, async base => {
    assert.equal((await fetch(`${base}/docs`)).status, 200)
    const j = await (await fetch(`${base}/openapi.json`)).json()
    assert.deepEqual(j.security, [{ ApiKeyAuth: [] }])
    assert.equal(j.servers[1].url, 'https://example.onrender.com')
    assert.equal((await fetch(`${base}/api/stops?q=pondy`)).status, 401)
    assert.equal((await fetch(`${base}/api/stops?q=pondy`, { headers: { 'X-API-Key': 'k3y' } })).status, 200)
  })
})

test('docs routes only answer GET', () =>
  withServer({}, async base => {
    assert.equal((await fetch(`${base}/docs`, { method: 'POST' })).status, 405)
  }))
