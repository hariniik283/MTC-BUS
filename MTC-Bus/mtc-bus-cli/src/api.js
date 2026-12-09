// The programmatic "API" of the project. The terminal UI (cli.js) is just a thin layer over this.
import { loadData, createPlaces, norm } from './data.js'
import { createPlanner, istNowMinutes, parseClock, hm } from './planner.js'
import { FARES, calculateBusLegFare, distKm, inferBusCategory } from './fares.js'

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

  function timetable({ from, to, time } = {}) {
    const t0 = time ? parseClock(time) : istNowMinutes()
    if (t0 == null) return { ok: false, error: 'BAD_TIME', message: `Invalid time "${time}". Use HH:MM (24-hour), e.g. 09:30.` }

    const A = resolvePlace(from)
    const B = resolvePlace(to)
    if (!A.chosen) return { ok: false, error: 'NO_PLACE', which: 'from', message: `No MTC bus stop found matching "${from}".` }
    if (!B.chosen) return { ok: false, error: 'NO_PLACE', which: 'to', message: `No MTC bus stop found matching "${to}".` }
    if (norm(A.chosen.name) === norm(B.chosen.name)) return { ok: false, error: 'SAME_PLACE', message: 'Starting point and destination are the same stop.' }

    const origins = new Set(areaIds(from, A))
    const destinations = new Set(areaIds(to, B))
    const windowEnd = t0 + 1440
    const trips = []

    data.r.forEach((route, routeId) => {
      const stopIds = route[2]
      const offsets = route[3]
      const starts = route[4]
      for (let fromIndex = 0; fromIndex < stopIds.length - 1; fromIndex++) {
        if (!origins.has(stopIds[fromIndex])) continue
        let toIndex = fromIndex + 1
        while (toIndex < stopIds.length && !destinations.has(stopIds[toIndex])) toIndex++
        if (toIndex >= stopIds.length) continue

        const fromOffset = offsets[fromIndex] || 0
        const toOffset = offsets[toIndex] || 0
        starts.forEach((start, tripIndex) => {
          let departureMinute = start + fromOffset
          if (departureMinute < t0) {
            departureMinute += (Math.floor((t0 - departureMinute) / 1440) + 1) * 1440
          }
          while (departureMinute < windowEnd) {
            const dayOffset = Math.floor(departureMinute / 1440) - Math.floor(t0 / 1440)
            trips.push({
              id: `${routeId}:${fromIndex}:${tripIndex}:${departureMinute}`,
              route: route[0],
              direction: route[1],
              from: data.s[stopIds[fromIndex]][0],
              to: data.s[stopIds[toIndex]][0],
              day: dayOffset === 0 ? 'Today' : 'Tomorrow',
              departureMinute,
              departure: hm(departureMinute),
              arrival: hm(departureMinute + toOffset - fromOffset),
              durationMins: Math.max(0, Math.round(toOffset - fromOffset)),
              stops: toIndex - fromIndex
            })
            departureMinute += 1440
          }
        })
      }
    })

    trips.sort((a, b) => a.departureMinute - b.departureMinute ||
      a.route.localeCompare(b.route, undefined, { numeric: true }))

    return {
      ok: true,
      from: A.chosen.name,
      to: B.chosen.name,
      generatedAt: hm(t0),
      windowHours: 24,
      count: trips.length,
      trips: trips.map(({ departureMinute, ...trip }) => trip)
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
            routeId: ri,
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
            fareByType: {
              ordinary: fare.allCategoryFares.ordinary,
              express: fare.allCategoryFares.express,
              deluxe: fare.allCategoryFares.deluxe,
              ac: fare.allCategoryFares.ev_ac
            },
            stopNames: stops.map(s => s[0])
          }
        })
      }))
  }

  function routeFare({ routeId, fromIndex, toIndex, category } = {}) {
    if (routeId === undefined || fromIndex === undefined || toIndex === undefined || !category) {
      return { ok: false, error: 'MISSING_PARAM', message: '"routeId", "fromIndex", "toIndex", and "category" are required.' }
    }
    if (!Number.isInteger(routeId) || !Number.isInteger(fromIndex) || !Number.isInteger(toIndex)) {
      return { ok: false, error: 'BAD_PARAM', message: '"routeId", "fromIndex", and "toIndex" must be integers.' }
    }
    if (!CATEGORIES.includes(category)) {
      return { ok: false, error: 'BAD_CATEGORY', message: `Unknown bus category "${category}". Use one of: ${CATEGORIES.join(', ')}` }
    }
    const route = data.r[routeId]
    if (!route) return { ok: false, error: 'NO_ROUTE', message: `No route found for routeId "${routeId}".` }
    if (fromIndex < 0 || toIndex <= fromIndex || toIndex >= route[2].length) {
      return { ok: false, error: 'BAD_PARAM', message: 'Stop indexes must select a boarding stop and a later destination on the same route.' }
    }

    const ids = route[2].slice(fromIndex, toIndex + 1)
    let rawDistanceKm = 0
    for (let i = 0; i < ids.length - 1; i++) {
      const from = data.s[ids[i]]
      const to = data.s[ids[i + 1]]
      rawDistanceKm += distKm(from[1], from[2], to[1], to[2])
    }
    const fare = calculateBusLegFare({
      route: route[0],
      long: route[1],
      fromStop: data.s[ids[0]][0],
      toStop: data.s[ids.at(-1)][0],
      stopsCount: ids.length - 1,
      rawDistanceKm,
      preferredCategory: category
    })
    return {
      ok: true,
      route: route[0],
      direction: route[1],
      from: data.s[ids[0]][0],
      to: data.s[ids.at(-1)][0],
      fareRs: fare.effectiveFare ?? fare.finalFare,
      fareExact: fare.exact,
      stages: fare.stages,
      distanceKm: fare.distanceKm,
      category: fare.busCategory,
      categoryLabel: fare.busCategoryLabel,
      stageSource: fare.stageSource,
      fareSource: fare.fareSource
    }
  }

  function routeMap({ routeId } = {}) {
    if (routeId === undefined || !Number.isInteger(routeId) || routeId < 0) {
      return { ok: false, error: 'BAD_PARAM', message: '"routeId" must be a non-negative integer.' }
    }
    const route = data.r[routeId]
    if (!route) return { ok: false, error: 'NO_ROUTE', message: `No route found for routeId "${routeId}".` }

    const inferred = inferBusCategory(route[0], route[1])
    const category = inferred.isMixedFleet
      ? 'unknown'
      : (['ac', 'ev_ac', 'chennai_ula_ac'].includes(inferred.inferred)
        ? 'ac'
        : (['deluxe', 'ev_deluxe', 'night'].includes(inferred.inferred)
          ? 'deluxe'
          : (inferred.inferred === 'express' ? 'express' : 'ordinary')))

    return {
      ok: true,
      routeId,
      route: route[0],
      direction: route[1],
      category,
      mixedFleet: inferred.isMixedFleet,
      typeLabel: inferred.isMixedFleet ? 'Mixed fleet · type not in timetable' : category.toUpperCase(),
      stops: route[2].map((stopId, index) => {
        const stop = data.s[stopId]
        return {
          name: stop[0],
          lat: stop[1],
          lon: stop[2],
          offsetMin: route[3][index] || 0
        }
      }),
      tripStarts: route[4]
    }
  }

  return { journey, timetable, routeFare, routeMap, resolvePlace, searchStops, searchRoutes, meta: { dataVersion: data.v, stops: data.s.length, routePatterns: data.r.length } }
}
