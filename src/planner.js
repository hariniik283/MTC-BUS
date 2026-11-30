// Bus-only journey planner for Chennai MTC.
// Timetable-based RAPTOR rounds: direct buses, plus up to 2 changes (walking <= 300 m between stops).
import { calculateBusLegFare, distKm } from './fares.js'

const KX = Math.cos((13.05 * Math.PI) / 180)
const WALK_M_PER_MIN = 80
const CIRCUITY = 1.3 // street vs straight-line walking distance
const BOARD_BUF = 1 // minutes needed to be at the stop before the bus
const MAX_ROUNDS = 3 // 3 rides = 2 changes
const MAX_WAIT = 120 // ignore buses more than 2 h away
const TRANSFER_M = 300 // max walk between two stops when changing buses
const INF = 1e9
const CHANGE_PENALTY = 10 // minutes added per change when ranking options

const dm = (la1, lo1, la2, lo2) => Math.hypot(la1 - la2, (lo1 - lo2) * KX) * 111195
const walkMin = m => (m * CIRCUITY) / WALK_M_PER_MIN

export const hm = m => {
  m = ((Math.round(m) % 1440) + 1440) % 1440
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
}

export function istNowMinutes() {
  const p = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date())
  const g = t => +(p.find(x => x.type === t)?.value || 0)
  return g('hour') * 60 + g('minute')
}

export function parseClock(t) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim())
  if (!m || +m[1] > 23 || +m[2] > 59) return null
  return +m[1] * 60 + +m[2]
}

export function createPlanner(D) {
  const S = D.s
  const R = D.r
  const N = S.length
  const lat = new Float64Array(N)
  const lon = new Float64Array(N)
  S.forEach((s, i) => { lat[i] = s[1]; lon[i] = s[2] })

  // ---- spatial grid for walking links ----
  const CLAT = 0.004
  const CLON = 0.0045
  const grid = new Map()
  const gk = (x, y) => x * 100003 + y
  for (let i = 0; i < N; i++) {
    const k = gk(Math.floor(lon[i] / CLON), Math.floor(lat[i] / CLAT))
    if (!grid.has(k)) grid.set(k, [])
    grid.get(k).push(i)
  }
  const nb = Array.from({ length: N }, () => [])
  for (let i = 0; i < N; i++) {
    const cx = Math.floor(lon[i] / CLON)
    const cy = Math.floor(lat[i] / CLAT)
    for (let x = cx - 1; x <= cx + 1; x++) {
      for (let y = cy - 1; y <= cy + 1; y++) {
        for (const j of grid.get(gk(x, y)) || []) {
          if (j === i) continue
          const d = dm(lat[i], lon[i], lat[j], lon[j])
          if (d <= TRANSFER_M) nb[i].push([j, d])
        }
      }
    }
  }

  // ---- stop -> patterns ----
  const stopPat = Array.from({ length: N }, () => [])
  R.forEach((r, ri) => r[2].forEach((s, pos) => stopPat[s].push([ri, pos])))

  /** earliest "virtual trip base" we can catch at position p of route ri if we are at the stop at time `prev` */
  function boardBase(ri, p, prev) {
    const st = R[ri][4]
    const off = R[ri][3][p]
    if (!st.length) return INF
    const need = prev + BOARD_BUF - off - 1e-9
    const day = Math.floor(need / 1440)
    const loc = need - day * 1440
    let lo = 0
    let hi = st.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (st[mid] >= loc) hi = mid
      else lo = mid + 1
    }
    const base = lo < st.length ? day * 1440 + st[lo] : (day + 1) * 1440 + st[0]
    return base + off - prev > MAX_WAIT ? INF : base
  }

  // ---- RAPTOR ----
  function run(origins, dests, t0) {
    const mk = () => ({
      a: new Float64Array(N).fill(INF),
      t: new Uint8Array(N), // 0 origin, 1 ride, 2 walk
      rk: new Uint8Array(N),
      p: new Int32Array(N),
      bp: new Int16Array(N),
      ap: new Int16Array(N),
      from: new Int32Array(N).fill(-1),
      w: new Float64Array(N)
    })
    const clone = r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.slice()]))
    const r0 = mk()
    let marked = new Set()
    for (const id of origins) { r0.a[id] = t0; marked.add(id) }
    const rounds = [r0]
    const found = []

    for (let k = 1; k <= MAX_ROUNDS && marked.size; k++) {
      const prev = rounds[k - 1]
      const cur = clone(prev)
      const Q = new Map()
      const improved = new Set()
      for (const s of marked) {
        for (const [ri, pos] of stopPat[s]) {
          if (!Q.has(ri) || Q.get(ri) > pos) Q.set(ri, pos)
        }
      }
      for (const [ri, pos0] of Q) {
        const stops = R[ri][2]
        const off = R[ri][3]
        let base = INF
        let bp = -1
        let bs = -1
        for (let p = pos0; p < stops.length; p++) {
          const s = stops[p]
          if (base < INF) {
            const a = base + off[p]
            if (a < cur.a[s] - 1e-9) {
              cur.a[s] = a; cur.t[s] = 1; cur.rk[s] = k; cur.p[s] = ri; cur.bp[s] = bp; cur.ap[s] = p; cur.from[s] = bs
              improved.add(s)
            }
          }
          const pa = prev.a[s]
          if (pa < INF) {
            const nbBase = boardBase(ri, p, pa)
            if (nbBase < base) { base = nbBase; bp = p; bs = s }
          }
        }
      }
      const next = new Set(improved)
      for (const s of improved) {
        for (const [s2, d] of nb[s]) {
          const tt = cur.a[s] + walkMin(d)
          if (tt < cur.a[s2] - 1e-9) {
            cur.a[s2] = tt; cur.t[s2] = 2; cur.rk[s2] = k; cur.from[s2] = s; cur.w[s2] = d
            next.add(s2)
          }
        }
      }
      rounds.push(cur)
      marked = next

      // best few destination stops reached in this round
      const cands = []
      for (const id of dests) {
        if (cur.a[id] < INF && cur.t[id] !== 0) cands.push({ id, a: cur.a[id] })
      }
      cands.sort((x, y) => x.a - y.a)
      for (const c of cands.slice(0, 3)) found.push(legsOf(rounds, k, c.id))
    }
    return found
  }

  function legsOf(rounds, k, id) {
    const rev = []
    let s = id
    let kk = k
    for (;;) {
      const r = rounds[kk]
      const ty = r.t[s]
      if (ty === 1) { rev.push({ k: 'ride', ri: r.p[s], bp: r.bp[s], ap: r.ap[s] }); kk = r.rk[s] - 1; s = r.from[s] }
      else if (ty === 2) { rev.push({ k: 'walk', fromStop: r.from[s], toStop: s, d: r.w[s] }); kk = r.rk[s]; s = r.from[s] }
      else break
    }
    return rev.reverse()
  }

  /** All direct buses (no change) from any origin stop to any destination stop. */
  function directLegs(origins, dests) {
    const dset = new Set(dests)
    const out = []
    for (const o of origins) {
      for (const [ri, pos] of stopPat[o]) {
        const stops = R[ri][2]
        for (let q = pos + 1; q < stops.length; q++) {
          if (dset.has(stops[q])) { out.push([{ k: 'ride', ri, bp: pos, ap: q }]); break }
        }
      }
    }
    return out
  }

  // ---- forward simulation: exact clock times for a leg list ----
  function simulate(legs, t0) {
    let t = t0
    const steps = []
    for (const g of legs) {
      if (g.k === 'walk') {
        const mins = walkMin(g.d)
        steps.push({ type: 'walk', from: g.fromStop, to: g.toStop, start: t, end: t + mins, metres: Math.round((g.d * CIRCUITY) / 10) * 10 })
        t += mins
      } else {
        const base = boardBase(g.ri, g.bp, t)
        if (base >= INF) return null
        const dep = base + R[g.ri][3][g.bp]
        const arr = base + R[g.ri][3][g.ap]
        if (dep - t > 0.5) steps.push({ type: 'wait', at: R[g.ri][2][g.bp], start: t, end: dep })
        steps.push({ type: 'bus', ri: g.ri, bp: g.bp, ap: g.ap, start: dep, end: arr })
        t = arr
      }
    }
    return { steps, arrive: t }
  }

  function buildOption(legs, t0, fareOpts) {
    const sim = simulate(legs, t0)
    if (!sim) return null
    const r = Math.round
    const rides = []
    const timeline = []
    let rideMin = 0
    let waitMin = 0
    let walkMetres = 0
    let fareTotal = 0
    let fareRangeMin = 0
    let fareRangeMax = 0
    let allExact = true

    for (const s of sim.steps) {
      if (s.type === 'wait') {
        const dur = r(s.end - s.start)
        waitMin += dur
        timeline.push({ type: 'wait', at: S[s.at][0], from: hm(s.start), to: hm(s.end), mins: dur })
      } else if (s.type === 'walk') {
        walkMetres += s.metres
        timeline.push({ type: 'walk', from: S[s.from][0], to: S[s.to][0], metres: s.metres, mins: Math.max(1, r(s.end - s.start)) })
      } else {
        const route = R[s.ri]
        const ids = route[2].slice(s.bp, s.ap + 1)
        let rawKm = 0
        for (let j = 0; j < ids.length - 1; j++) rawKm += distKm(lat[ids[j]], lon[ids[j]], lat[ids[j + 1]], lon[ids[j + 1]])
        const fare = calculateBusLegFare({
          route: route[0],
          long: route[1],
          fromStop: S[ids[0]][0],
          toStop: S[ids.at(-1)][0],
          stopsCount: ids.length - 1,
          rawDistanceKm: rawKm,
          depMin: s.start,
          preferredCategory: fareOpts.category || null,
          concession: fareOpts.concession || null
        })
        const mins = Math.max(1, r(s.end - s.start))
        rideMin += mins
        fareTotal += fare.effectiveFare ?? fare.finalFare ?? 0
        fareRangeMin += fare.concessionApplied ? 0 : fare.fareRange?.min ?? fare.finalFare ?? 0
        fareRangeMax += fare.concessionApplied ? 0 : fare.fareRange?.max ?? fare.finalFare ?? 0
        if (!fare.exact) allExact = false
        const leg = {
          type: 'bus',
          route: route[0],
          direction: route[1],
          towards: S[route[2].at(-1)][0],
          board: S[ids[0]][0],
          alight: S[ids.at(-1)][0],
          departs: hm(s.start),
          arrives: hm(s.end),
          rideMins: mins,
          stops: ids.length - 1,
          distanceKm: fare.distanceKm,
          stages: fare.stages,
          busCategory: fare.busCategoryLabel,
          mixedFleet: !!fare.isMixedFleet,
          fare: fare.effectiveFare ?? fare.finalFare,
          fareByType: fare.allCategoryFares
            ? {
                ordinary: fare.allCategoryFares.ordinary,
                express: fare.allCategoryFares.express,
                deluxe: fare.allCategoryFares.deluxe,
                ac: fare.allCategoryFares.ev_ac
              }
            : null,
          fareExact: !!fare.exact,
          fareNote: fare.stageSource,
          concession: fare.concessionApplied,
          concessionRejected: fare.concessionRejectedReason
        }
        rides.push(leg)
        timeline.push(leg)
      }
    }
    const arrMin = r(sim.arrive)
    const totalMins = arrMin - r(t0)
    const changes = Math.max(0, rides.length - 1)
    return {
      timeMins: rideMin,
      totalMins,
      waitMins: waitMin,
      walkMetres,
      changes,
      departs: hm(t0),
      arrives: hm(arrMin),
      arrMin,
      fare: fareTotal,
      fareRange: fareRangeMax > fareRangeMin ? { min: fareRangeMin, max: fareRangeMax } : null,
      fareExact: allExact,
      legs: timeline,
      id: legs.filter(g => g.k === 'ride').map(g => `${g.ri}:${g.bp}:${g.ap}`).join('|')
    }
  }

  /**
   * Plan from one place to another. `origins` / `dests` are arrays of stop ids.
   * Returns options ranked best first (earliest arrival with a small penalty per change).
   */
  function plan(origins, dests, t0, fareOpts = {}) {
    const seen = new Map()
    const all = [...directLegs(origins, dests), ...run(origins, dests, t0)]
    for (const legs of all) {
      if (!legs.length) continue
      const opt = buildOption(legs, t0, fareOpts)
      if (opt && !seen.has(opt.id)) seen.set(opt.id, opt)
    }
    return [...seen.values()].sort(
      (x, y) => x.arrMin + x.changes * CHANGE_PENALTY - (y.arrMin + y.changes * CHANGE_PENALTY) || x.fare - y.fare
    )
  }

  return { plan, stopsOnRoute: ri => R[ri][2].map(si => S[si][0]) }
}
