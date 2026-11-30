// The programmatic "API" of the project. The terminal UI (cli.js) is just a thin layer over this.
import { loadData, createPlaces, norm } from './data.js'
import { createPlanner, istNowMinutes, parseClock, hm } from './planner.js'
import { FARES, calculateBusLegFare, distKm } from './fares.js'

export const CATEGORIES = Object.keys(FARES.bus.categories)
export const CONCESSIONS = ['women_free', 'student_pass', 'pwd_free']

export function createService(data = loadData()) {
  const places = createPlaces(data)
  const planner = createPlanner(data)

  /** Resolve free text to a place. `exact` is true when the match is unambiguous. */
  function resolvePlace(text) {
    if (text && typeof text === 'object' && Array.isArray(text.ids)) return { chosen: text, candidates: [text], exact: true }
    const candidates = places.search(text)
    if (!candidates.length) return { chosen: null, candidates: [], exact: false }
    const top = candidates[0]
    const exact = top.score >= 95 || candidates.length === 1 || (candidates[1] && top.score - candidates[1].score >= 20 && top.score >= 80)
    return { chosen: top, candidates, exact }
  }

  const AREA_RADIUS_KM = 1.2
  /**
   * A loosely typed name ("Koyambedu") means an AREA: the best match plus other stops of the same name
   * that lie within ~1.2 km of it. An exact name or a stop the user picked stays a single place.
   */
  function areaIds(text, r) {
    if (!r.chosen || r.exact || r.chosen.alias || typeof text !== 'string') return r.chosen?.ids || []
    const q = norm(text)
    const c0 = data.s[r.chosen.ids[0]]
    const ids = new Set(r.chosen.ids)
    for (const p of places.search(text, 40)) {
      if (p.score < 60 && !norm(p.name).includes(q)) continue
      const s0 = data.s[p.ids[0]]
      if (distKm(c0[1], c0[2], s0[1], s0[2]) <= AREA_RADIUS_KM) p.ids.forEach(i => ids.add(i))
    }
    return [...ids]
  }

  /**
   * journey({ from, to, time?, category?, concession?, limit? })
   *   from/to : free text (stop name) or a place object returned by resolvePlace()
   *   time    : 'HH:MM' (IST). Defaults to the current time in Chennai.
   */
  function journey({ from, to, time, category, concession, limit = 3 } = {}) {
    const t0 = time ? parseClock(time) : istNowMinutes()
    if (t0 == null) return { ok: false, error: 'BAD_TIME', message: `Invalid time "${time}". Use HH:MM (24-hour), e.g. 09:30.` }
    if (category && !CATEGORIES.includes(category)) return { ok: false, error: 'BAD_CATEGORY', message: `Unknown bus category "${category}". Use one of: ${CATEGORIES.join(', ')}` }
    if (concession && !CONCESSIONS.includes(concession)) return { ok: false, error: 'BAD_CONCESSION', message: `Unknown concession "${concession}". Use one of: ${CONCESSIONS.join(', ')}` }

    const A = resolvePlace(from)
    const B = resolvePlace(to)
    if (!A.chosen) return { ok: false, error: 'NO_PLACE', which: 'from', message: `No MTC bus stop found matching "${from}".` }
    if (!B.chosen) return { ok: false, error: 'NO_PLACE', which: 'to', message: `No MTC bus stop found matching "${to}".` }
    if (norm(A.chosen.name) === norm(B.chosen.name)) return { ok: false, error: 'SAME_PLACE', message: 'Starting point and destination are the same stop.' }

    const fareOpts = { category, concession }
    const idsA = areaIds(from, A)
    const idsB = areaIds(to, B)
    let options = planner.plan(idsA, idsB, t0, fareOpts)
    let widened = false

    if (!options.length && typeof from === 'string' && typeof to === 'string') {
      // Fallback: treat every stop whose name contains the typed text as the same "area".
      const ea = places.expand(from)
      const eb = places.expand(to)
      const ia = [...new Set(ea.flatMap(p => p.ids))]
      const ib = [...new Set(eb.flatMap(p => p.ids))]
      if (ia.length && ib.length && (ia.length > A.chosen.ids.length || ib.length > B.chosen.ids.length)) {
        options = planner.plan(ia, ib, t0, fareOpts)
        widened = options.length > 0
      }
    }

    const base = {
      from: { query: typeof from === 'string' ? from : from.name, name: A.chosen.name, exactMatch: A.exact, stopsConsidered: idsA.length, otherMatches: A.candidates.slice(1, 4).map(c => c.name) },
      to: { query: typeof to === 'string' ? to : to.name, name: B.chosen.name, exactMatch: B.exact, stopsConsidered: idsB.length, otherMatches: B.candidates.slice(1, 4).map(c => c.name) },
      leaveAt: hm(t0),
      leaveAtMin: t0,
      timezone: 'Asia/Kolkata'
    }
    if (!options.length) {
      return {
        ok: false,
        error: 'NO_ROUTE',
        ...base,
        message: `No MTC bus connection found from "${A.chosen.name}" to "${B.chosen.name}" within 2 hours of ${hm(t0)} (max 2 changes). Try another time with --time HH:MM, or a nearby stop name.`
      }
    }
    // drop silly multi-bus plans that include a 1-stop hop (walking is better), unless nothing else exists
    const sensible = options.filter(o => !(o.changes > 0 && o.legs.some(l => l.type === 'bus' && l.stops <= 1)))
    if (sensible.length) options = sensible
    // hide alternatives that get there much later than the best option (e.g. a direct bus 2 hours away)
    options = options.filter(o => o.arrMin <= options[0].arrMin + 60)
    return {
      ok: true,
      ...base,
      widenedSearch: widened,
      dataVersion: data.v,
      best: options[0],
      options: options.slice(0, Math.max(1, limit)),
      fareSource: FARES.bus.source
    }
  }

  function searchStops(text, limit = 10) {
    return places.search(text, limit).map(p => ({ name: p.name, busRoutes: p.routes, stopPoints: p.ids.length }))
  }

  function searchRoutes(text, limit = 30) {
    const q = String(text || '').trim().toLowerCase()
    const byShort = new Map()
    data.r.forEach((r, ri) => {
      if (q && !(r[0].toLowerCase() === q || r[0].toLowerCase().startsWith(q))) return
      if (!byShort.has(r[0])) byShort.set(r[0], [])
      byShort.get(r[0]).push(ri)
    })
    return [...byShort]
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
      .slice(0, limit)
      .map(([short, ris]) => ({
        route: short,
        variants: ris.map(ri => {
          const r = data.r[ri]
          const stops = r[2].map(si => data.s[si])
          let km = 0
          for (let i = 0; i < stops.length - 1; i++) km += distKm(stops[i][1], stops[i][2], stops[i + 1][1], stops[i + 1][2])
          const fare = calculateBusLegFare({
            route: r[0], long: r[1], fromStop: stops[0][0], toStop: stops.at(-1)[0],
            stopsCount: stops.length - 1, rawDistanceKm: km
          })
          const starts = r[4]
          return {
            direction: r[1],
            from: stops[0][0],
            to: stops.at(-1)[0],
            stops: stops.length,
            durationMins: Math.round(r[3].at(-1)),
            firstBus: hm(starts[0]),
            lastBus: hm(starts.at(-1)),
            tripsPerDay: starts.length,
            category: fare.busCategoryLabel,
            endToEndFare: fare.finalFare,
            stopNames: stops.map(s => s[0])
          }
        })
      }))
  }

  return { journey, resolvePlace, searchStops, searchRoutes, meta: { dataVersion: data.v, stops: data.s.length, routePatterns: data.r.length } }
}
