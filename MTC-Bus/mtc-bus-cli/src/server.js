// HTTP JSON API for MTC bus time + fare. Zero dependencies (Node built-in `http`).
//
//   GET  /api/journey?from=Tambaram&to=Broadway&time=09:30
//   POST /api/journey   {"from":"Tambaram","to":"Broadway","time":"09:30"}
//   GET  /api/stops?q=pondy
//   GET  /api/routes?q=21G
//   GET  /health
//   GET  /docs          Swagger UI (interactive documentation)
//   GET  /openapi.json  the OpenAPI 3 specification
//
// Environment variables (all optional):
//   PORT=3000          HOST=0.0.0.0        RATE_LIMIT=60 (requests/min/IP, 0 = off)
//   API_KEY=secret     (if set, clients must send header  X-API-Key: secret)
//   CORS_ORIGIN=*      (set to your website origin to restrict browsers)
//   PUBLIC_URL=https://your-service.onrender.com   (adds your public URL to the Swagger "Servers" list)
//   TRUST_PROXY=1      (behind Render/Nginx/Cloudflare: use X-Forwarded-For for the client IP)
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createService, CATEGORIES, CONCESSIONS } from './api.js'
import { buildOpenApi, swaggerHtml } from './openapi.js'

const STATUS = {
  MISSING_PARAM: 400, BAD_PARAM: 400, BAD_TIME: 400, BAD_CATEGORY: 400, BAD_CONCESSION: 400, SAME_PLACE: 400,
  NO_PLACE: 404, NO_ROUTE: 404
}
const MAX_BODY = 10 * 1024
const MAX_TEXT = 100
const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..', 'frontend')
const STATIC_FILES = new Map([
  ['/', path.join(FRONTEND_ROOT, 'index.html')],
  ['/css/style.css', path.join(FRONTEND_ROOT, 'css', 'style.css')],
  ['/js/api.js', path.join(FRONTEND_ROOT, 'js', 'api.js')],
  ['/js/ui.js', path.join(FRONTEND_ROOT, 'js', 'ui.js')],
  ['/js/route-map.js', path.join(FRONTEND_ROOT, 'js', 'route-map.js')],
  ['/js/app.js', path.join(FRONTEND_ROOT, 'js', 'app.js')]
])
const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8'
}

async function sendStatic(res, route) {
  const file = STATIC_FILES.get(route)
  const body = await readFile(file)
  res.writeHead(200, {
    'Content-Type': STATIC_TYPES[path.extname(file)],
    'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache'
  })
  res.end(body)
}

const DOCS = {
  name: 'MTC Bus API',
  description: 'Chennai MTC bus travel time and fare. Times come from the scheduled timetable, not live GPS.',
  documentation: { apiInfo: '/api-info', swaggerUi: '/docs', openapi: '/openapi.json' },
  endpoints: {
    'GET /api/journey': {
      query: {
        from: 'required — starting bus stop / place (e.g. Tambaram)',
        to: 'required — destination (e.g. Broadway)',
        time: 'optional HH:MM, 24-hour IST (default: now)',
        category: `optional — ${CATEGORIES.filter(c => !['ac', 'chennai_ula'].includes(c)).join(' | ')}`,
        concession: `optional — ${CONCESSIONS.join(' | ')}`,
        limit: 'optional 1-10 — how many options to return (default 3)'
      },
      example: '/api/journey?from=Tambaram&to=Broadway&time=09:30'
    },
    'POST /api/journey': 'same fields as JSON body',
    'GET /api/stops': { query: { q: 'text to search', limit: 'optional 1-25' }, example: '/api/stops?q=pondy' },
    'GET /api/routes': { query: { q: 'bus number prefix, e.g. 21G' }, example: '/api/routes?q=70' },
    'GET /api/route-fare': {
      query: {
        routeId: 'required — routeId from /api/routes',
        fromIndex: 'required — zero-based boarding stop index',
        toIndex: 'required — zero-based destination stop index, after fromIndex',
        category: `required — ${CATEGORIES.join(' | ')}`
      },
      example: '/api/route-fare?routeId=123&fromIndex=0&toIndex=4&category=ordinary'
    },
    'GET /api/timetable': {
      query: {
        from: 'required — boarding stop',
        to: 'required — destination stop',
        time: 'optional HH:MM, 24-hour IST (default: now)'
      },
      example: '/api/timetable?from=Perambur%20Bus%20Terminus&to=Island%20Ground%20Terminus'
    },
    'GET /api/route-map': {
      query: {
        routeId: 'required — routeId from /api/routes'
      },
      example: '/api/route-map?routeId=123'
    },
    'GET /health': 'liveness check',
    'GET /api-info': 'API endpoint discovery'
  }
}

function summarise(r) {
  if (!r.ok) return r
  const b = r.best
  return {
    ok: true,
    summary: {
      from: r.from.name,
      to: r.to.name,
      time: `${b.timeMins} mins`,
      fare: `₹${b.fare}`,
      timeMins: b.timeMins,
      fareRs: b.fare,
      totalMins: b.totalMins,
      departs: b.departs,
      arrives: b.arrives,
      changes: b.changes,
      fareExact: b.fareExact
    },
    ...r
  }
}

export function createApp(svc = createService(), env = process.env) {
  const rateLimit = env.RATE_LIMIT === undefined ? 60 : Math.max(0, parseInt(env.RATE_LIMIT, 10) || 0)
  const apiKey = env.API_KEY || ''
  const corsOrigin = env.CORS_ORIGIN || '*'
  const trustProxy = env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true'
  const openApiDoc = buildOpenApi({ publicUrl: env.PUBLIC_URL || '', apiKeyRequired: !!apiKey })
  const OPEN_ROUTES = new Set([...STATIC_FILES.keys(), '/api-info', '/docs', '/openapi.json'])

  // ---- tiny in-memory rate limiter (per client IP, fixed 60 s window) ----
  const hits = new Map()
  const sweep = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k)
  }, 60_000)
  sweep.unref()

  const clientIp = req => {
    if (trustProxy) {
      const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
      if (x) return x
    }
    return req.socket.remoteAddress || 'unknown'
  }

  const send = (res, code, body, headers = {}) => {
    const json = JSON.stringify(body, null, 2)
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(json),
      'Access-Control-Allow-Origin': corsOrigin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      ...headers
    })
    res.end(json)
  }
  const sendHtml = (res, html, headers = {}) => {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': Buffer.byteLength(html),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=300',
      ...headers
    })
    res.end(html)
  }
  const fail = (res, error, message, extra = {}) => send(res, STATUS[error] || 400, { ok: false, error, message }, extra)

  const readBody = req =>
    new Promise((resolve, reject) => {
      let size = 0
      const chunks = []
      req.on('data', c => {
        size += c.length
        if (size > MAX_BODY) { reject(Object.assign(new Error('Request body too large'), { code: 'TOO_LARGE' })); req.destroy(); return }
        chunks.push(c)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
    })

  const text = (v, name) => {
    if (v === undefined || v === null || v === '') return undefined
    if (typeof v !== 'string') throw Object.assign(new Error(`"${name}" must be text`), { code: 'BAD_PARAM' })
    if (v.length > MAX_TEXT) throw Object.assign(new Error(`"${name}" is too long (max ${MAX_TEXT} characters)`), { code: 'BAD_PARAM' })
    return v.trim()
  }

  function journey(input) {
    const from = text(input.from, 'from')
    const to = text(input.to, 'to')
    if (!from || !to) throw Object.assign(new Error('Both "from" and "to" are required.'), { code: 'MISSING_PARAM' })
    let limit = 3
    if (input.limit !== undefined && input.limit !== '') {
      limit = Number(input.limit)
      if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw Object.assign(new Error('"limit" must be a whole number from 1 to 10'), { code: 'BAD_PARAM' })
    }
    return summarise(svc.journey({
      from, to, limit,
      time: text(input.time, 'time'),
      category: text(input.category, 'category'),
      concession: text(input.concession, 'concession')
    }))
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      const route = url.pathname.replace(/\/+$/, '') || '/'

      if (req.method === 'OPTIONS') return send(res, 204, {}, { 'Access-Control-Max-Age': '86400' })
      if (route === '/health') return send(res, 200, { status: 'ok', ...svc.meta, uptimeSeconds: Math.round(process.uptime()) })

      // ---- API key (optional) ----
      if (apiKey && !OPEN_ROUTES.has(route)) {
        const given = Buffer.from(String(req.headers['x-api-key'] || ''))
        const want = Buffer.from(apiKey)
        if (given.length !== want.length || !timingSafeEqual(given, want)) {
          return send(res, 401, { ok: false, error: 'UNAUTHORIZED', message: 'Missing or invalid X-API-Key header.' })
        }
      }

      // ---- rate limit ----
      let rl = {}
      if (rateLimit > 0) {
        const ip = clientIp(req)
        const now = Date.now()
        let h = hits.get(ip)
        if (!h || h.reset <= now) { h = { n: 0, reset: now + 60_000 }; hits.set(ip, h) }
        h.n++
        rl = { 'X-RateLimit-Limit': String(rateLimit), 'X-RateLimit-Remaining': String(Math.max(0, rateLimit - h.n)) }
        if (h.n > rateLimit) {
          const wait = Math.ceil((h.reset - now) / 1000)
          return send(res, 429, { ok: false, error: 'RATE_LIMITED', message: `Too many requests. Try again in ${wait}s.` }, { ...rl, 'Retry-After': String(wait) })
        }
      }

      if (route === '/' && req.method === 'GET') return await sendStatic(res, route)
      if (route === '/api-info') return send(res, 200, DOCS, rl)
      if (route === '/openapi.json' && req.method === 'GET') return send(res, 200, openApiDoc, rl)
      if (route === '/docs' && req.method === 'GET') return sendHtml(res, swaggerHtml(), rl)
      if (req.method === 'GET' && STATIC_FILES.has(route)) return await sendStatic(res, route)

      if (route === '/api/journey') {
        let input
        if (req.method === 'GET') input = Object.fromEntries(url.searchParams)
        else if (req.method === 'POST') {
          const raw = await readBody(req)
          try { input = JSON.parse(raw || '{}') } catch { return fail(res, 'BAD_PARAM', 'Body must be valid JSON.', rl) }
          if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(res, 'BAD_PARAM', 'Body must be a JSON object.', rl)
        } else return send(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Use GET or POST.' }, { ...rl, Allow: 'GET, POST, OPTIONS' })
        const out = journey(input)
        return send(res, out.ok ? 200 : STATUS[out.error] || 400, out, rl)
      }

      if (req.method !== 'GET') return send(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED', message: 'Use GET.' }, { ...rl, Allow: 'GET, OPTIONS' })

      if (route === '/api/route-fare') {
        const number = name => {
          const value = url.searchParams.get(name)
          return value === null || value.trim() === '' ? undefined : Number(value)
        }
        const out = svc.routeFare({
          routeId: number('routeId'),
          fromIndex: number('fromIndex'),
          toIndex: number('toIndex'),
          category: url.searchParams.get('category') || undefined
        })
        return send(res, out.ok ? 200 : STATUS[out.error] || 400, out, rl)
      }

      if (route === '/api/timetable') {
        const from = text(url.searchParams.get('from'), 'from')
        const to = text(url.searchParams.get('to'), 'to')
        const time = text(url.searchParams.get('time'), 'time')
        if (!from || !to) return fail(res, 'MISSING_PARAM', 'Both "from" and "to" are required.', rl)
        const out = svc.timetable({ from, to, time })
        return send(res, out.ok ? 200 : STATUS[out.error] || 400, out, rl)
      }

      if (route === '/api/route-map') {
        const routeIdValue = url.searchParams.get('routeId')
        const out = svc.routeMap({
          routeId: routeIdValue === null || routeIdValue.trim() === '' ? undefined : Number(routeIdValue)
        })
        return send(res, out.ok ? 200 : STATUS[out.error] || 400, out, rl)
      }

      if (route === '/api/stops') {
        const q = text(url.searchParams.get('q'), 'q')
        if (!q) return fail(res, 'MISSING_PARAM', '"q" is required.', rl)
        const limit = Math.min(25, Math.max(1, parseInt(url.searchParams.get('limit'), 10) || 10))
        const stops = svc.searchStops(q, limit)
        return send(res, 200, { ok: true, query: q, count: stops.length, stops }, rl)
      }

      if (route === '/api/routes') {
        const q = text(url.searchParams.get('q'), 'q') || ''
        const routes = svc.searchRoutes(q, 30)
        return send(res, 200, { ok: true, query: q, count: routes.length, routes }, rl)
      }

      return send(res, 404, { ok: false, error: 'NOT_FOUND', message: 'Unknown path. See GET / for the list of endpoints.' }, rl)
    } catch (e) {
      if (e.code === 'TOO_LARGE') return send(res, 413, { ok: false, error: 'TOO_LARGE', message: `Body must be under ${MAX_BODY} bytes.` })
      if (STATUS[e.code]) return fail(res, e.code, e.message)
      console.error(e)
      return send(res, 500, { ok: false, error: 'INTERNAL', message: 'Something went wrong on the server.' })
    }
  })
  server.headersTimeout = 15_000
  server.requestTimeout = 15_000
  server.on('close', () => clearInterval(sweep))
  return server
}

// ---------- start when run directly: node src/server.js ----------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const port = parseInt(process.env.PORT, 10) || 3000
  const host = process.env.HOST || '0.0.0.0'
  const svc = createService()
  const app = createApp(svc)
  app.listen(port, host, () => {
    console.log(`MTC Bus API running  (data ${svc.meta.dataVersion}: ${svc.meta.stops} stops, ${svc.meta.routePatterns} routes)`)
    console.log(`  Local:    http://localhost:${port}/`)
    for (const list of Object.values(os.networkInterfaces()))
      for (const n of list || []) if (n.family === 'IPv4' && !n.internal) console.log(`  Network:  http://${n.address}:${port}/   (other devices on your Wi-Fi/LAN)`)
    console.log(`  Try:      http://localhost:${port}/api/journey?from=Tambaram&to=Broadway`)
    console.log(`  Docs:     http://localhost:${port}/docs   (Swagger UI)`)
    console.log(`  Rate limit: ${process.env.RATE_LIMIT === '0' ? 'off' : (process.env.RATE_LIMIT || 60) + ' req/min/IP'} · API key: ${process.env.API_KEY ? 'required' : 'not required'}`)
    console.log('Press Ctrl+C to stop.')
  })
  const stop = () => app.close(() => process.exit(0))
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}
