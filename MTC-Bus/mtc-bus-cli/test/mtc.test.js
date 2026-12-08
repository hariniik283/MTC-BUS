import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { loadData } from '../src/data.js'
import { createService } from '../src/api.js'
import { lookupStageFare, inferBusCategory, calculateBusLegFare } from '../src/fares.js'

const D = loadData()
const svc = createService(D)

test('official stage fare table endpoints (G.O. Ms. 48 / 2018)', () => {
  assert.equal(lookupStageFare('ordinary', 1), 5)
  assert.equal(lookupStageFare('ordinary', 30), 24)
  assert.equal(lookupStageFare('express', 1), 7)
  assert.equal(lookupStageFare('express', 30), 35)
  assert.equal(lookupStageFare('deluxe', 1), 11)
  assert.equal(lookupStageFare('deluxe', 30), 49)
  assert.equal(lookupStageFare('ev_ac', 1), 15)
  assert.equal(lookupStageFare('ev_ac', 30), 80)
})

test('night category applies between 22:30 and 04:30', () => {
  assert.equal(inferBusCategory('21G', 'x', 23 * 60).inferred, 'night')
  assert.equal(inferBusCategory('21G', 'x', 3 * 60).inferred, 'night')
  assert.notEqual(inferBusCategory('21G', 'x', 12 * 60).inferred, 'night')
})

test('women free travel only on ordinary/pink/small', () => {
  const base = { route: '21G', fromStop: 'a', toStop: 'b', stopsCount: 10, rawDistanceKm: 8 }
  assert.equal(calculateBusLegFare({ ...base, concession: 'women_free' }).effectiveFare, 0)
  const dlx = calculateBusLegFare({ ...base, route: 'D70', concession: 'women_free' })
  assert.ok(dlx.effectiveFare > 0 && dlx.concessionRejectedReason)
})

test('place search: exact, typo, alias', () => {
  assert.equal(svc.resolvePlace('Broadway').chosen.name, 'Broadway')
  assert.equal(svc.resolvePlace('broadwy').chosen.name, 'Broadway')
  assert.ok(svc.resolvePlace('T Nagar').chosen.ids.length >= 2)
  assert.ok(!/thadandar/i.test(svc.resolvePlace('T Nagar').chosen.name))
  assert.equal(svc.resolvePlace('zzzzqqq').chosen, null)
})

test('direct journey: ride time equals timetable offsets, fare is finite', () => {
  // pick a busy daytime route and plan between two of its stops
  const ri = D.r.findIndex(r => r[2].length > 12 && r[4].length > 20 && r[4].some(s => s >= 600 && s <= 700))
  const r = D.r[ri]
  const a = D.s[r[2][0]][0]
  const b = D.s[r[2][r[2].length - 1]][0]
  const res = svc.journey({ from: { name: a, ids: [r[2][0]] }, to: { name: b, ids: [r[2].at(-1)] }, time: '10:00', limit: 10 })
  assert.equal(res.ok, true)
  const direct = res.options.find(o => o.changes === 0 && o.legs.some(l => l.type === 'bus' && l.route === r[0]))
  assert.ok(direct, 'direct option should be offered')
  const leg = direct.legs.find(l => l.type === 'bus')
  assert.equal(leg.rideMins, Math.max(1, Math.round(r[3].at(-1) - r[3][0])))
  assert.ok(Number.isFinite(direct.fare) && direct.fare > 0)
  assert.equal(direct.timeMins, leg.rideMins)
})

test('night fare uses Night Service category on a route that runs at night', () => {
  const ri = D.r.findIndex(r => r[2].length > 8 && r[4].some(s => s >= 23 * 60 + 5 && s <= 23 * 60 + 40))
  assert.ok(ri >= 0)
  const r = D.r[ri]
  const start = r[4].find(s => s >= 23 * 60 + 5)
  const hh = String(Math.floor((start - 3) / 60)).padStart(2, '0'), mm = String((start - 3) % 60).padStart(2, '0')
  const res = svc.journey({ from: { name: 'o', ids: [r[2][0]] }, to: { name: 'd', ids: [r[2].at(-1)] }, time: `${hh}:${mm}`, limit: 10 })
  assert.equal(res.ok, true)
  assert.ok(res.options.some(o => o.legs.some(l => l.type === 'bus' && l.busCategory === 'Night Service')))
})

test('error handling', () => {
  assert.equal(svc.journey({ from: 'Broadway', to: 'Broadway' }).error, 'SAME_PLACE')
  assert.equal(svc.journey({ from: 'Broadway', to: 'Adyar', time: '25:99' }).error, 'BAD_TIME')
  assert.equal(svc.journey({ from: 'qqqqzzz', to: 'Adyar' }).error, 'NO_PLACE')
  assert.equal(svc.journey({ from: 'Broadway', to: 'Adyar', category: 'rocket' }).error, 'BAD_CATEGORY')
})

test('CLI: one-shot --json works end to end', () => {
  const out = execFileSync('node', ['bin/mtc.js', 'Tambaram', 'Chromepet', '--time', '10:00', '--json'], { encoding: 'utf8' })
  const j = JSON.parse(out)
  assert.equal(j.ok, true)
  assert.ok(j.best.timeMins > 0 && j.best.fare >= 0)
})

test('CLI: interactive mode over piped stdin', () => {
  const out = execFileSync('node', ['bin/mtc.js'], { encoding: 'utf8', input: '/time 10:00\nBroadway\nGuindy\nq\n' })
  assert.match(out, /time\s*:\s*"\d+ mins?"/)
  assert.match(out, /fare\s*:\s*"₹\d+"/)
})
