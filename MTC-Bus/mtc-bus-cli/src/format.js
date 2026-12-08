// Plain-text rendering of results (no UI libraries, just the terminal).
const useColor = process.stdout.isTTY && !process.env.NO_COLOR
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : String(s))
export const bold = s => c('1', s)
export const dim = s => c('2', s)
export const green = s => c('32', s)
export const yellow = s => c('33', s)
export const red = s => c('31', s)
export const cyan = s => c('36', s)

const rs = n => `₹${n}`
const mins = n => `${n} min${n === 1 ? '' : 's'}`

function legLines(l, n) {
  if (l.type === 'wait') return [`   ${dim('wait')}  ${mins(l.mins)} at ${l.at} (${l.from} → ${l.to})`]
  if (l.type === 'walk') return [`   ${dim('walk')}  ${l.metres} m (~${mins(l.mins)}) from ${l.from} to ${l.to}`]
  const out = []
  out.push(`  ${bold(cyan(`Bus ${l.route}`))}  towards ${l.towards}   ${dim(`[${l.busCategory}]`)}`)
  out.push(`     board  ${l.board}  ${dim('@')} ${l.departs}`)
  out.push(`     alight ${l.alight}  ${dim('@')} ${l.arrives}`)
  const fareTxt = l.concession ? `${rs(l.fare)} (${l.concession})` : rs(l.fare)
  out.push(`     ${l.stops} stops · ${mins(l.rideMins)} · ~${l.distanceKm} km · ${l.stages} fare stage${l.stages === 1 ? '' : 's'} · fare ${bold(fareTxt)}`)
  if (l.mixedFleet && l.fareByType && !l.concession) {
    out.push(`     ${dim(`Mixed-fleet route: Ordinary ${rs(l.fareByType.ordinary)} · Deluxe ${rs(l.fareByType.deluxe)} · A/C ${rs(l.fareByType.ac)} (depends on the bus that arrives)`)}`)
  }
  if (l.concessionRejected) out.push(`     ${yellow('note: ' + l.concessionRejected)}`)
  return out
}

export function renderOption(o, idx = null) {
  const lines = []
  if (idx != null) lines.push(bold(`Option ${idx}`) + dim(`  ·  ${o.changes === 0 ? 'direct bus' : `${o.changes} change${o.changes > 1 ? 's' : ''}`}  ·  leave ${o.departs}, arrive ${o.arrives}`))
  for (const l of o.legs) lines.push(...legLines(l))
  return lines.join('\n')
}

export function renderJourney(res, { all = false } = {}) {
  if (!res.ok) return red(`✖ ${res.message}`)
  const o = res.best
  const out = []
  out.push('')
  out.push(bold(`${res.from.name}  →  ${res.to.name}`) + dim(`   (MTC bus, leaving ${res.leaveAt} IST)`))
  for (const [k, p] of [['from', res.from], ['to', res.to]]) {
    if (p.exactMatch) continue
    const area = p.stopsConsidered > 1 ? ` (searched ${p.stopsConsidered} nearby stops)` : ''
    out.push(yellow(`  note: "${p.query}" → "${p.name}"${area}`))
  }
  if (res.widenedSearch) out.push(yellow('  note: no service between the exact stops, so nearby stops with the same name were included'))
  out.push('')
  out.push(`  ${bold('time')} : ${bold(green(`"${mins(o.timeMins)}"`))}${dim(o.legs.filter(l => l.type === 'bus').length > 1 ? '   (riding, all buses)' : '   (on the bus)')}`)
  out.push(`  ${bold('fare')} : ${bold(green(`"${rs(o.fare)}"`))}${o.fareRange && o.fareRange.max > o.fareRange.min ? dim(`   (${rs(o.fareRange.min)}–${rs(o.fareRange.max)} depending on bus type)`) : ''}`)
  out.push('')
  const extra = []
  extra.push(`total ${mins(o.totalMins)} from ${res.leaveAt}`)
  if (o.waitMins) extra.push(`${mins(o.waitMins)} waiting`)
  if (o.walkMetres) extra.push(`${o.walkMetres} m walking`)
  extra.push(`arrive ${o.arrives}`)
  out.push(dim('  ' + extra.join(' · ')))
  out.push('')
  out.push(renderOption(o))
  const alts = res.options.slice(1)
  if (alts.length && all) {
    out.push('')
    out.push(bold('Other options'))
    alts.forEach((a, i) => {
      out.push('')
      out.push(renderOption(a, i + 2))
      out.push(dim(`     → time ${mins(a.timeMins)} · fare ${rs(a.fare)} · total ${mins(a.totalMins)}`))
    })
  } else if (alts.length) {
    out.push('')
    out.push(dim(`  ${alts.length} more option${alts.length > 1 ? 's' : ''} available — add --all to see them.`))
  }
  out.push('')
  out.push(dim(o.fareExact
    ? '  Fare: official MTC stage table (G.O. Ms. No. 48). Times: scheduled timetable, not live GPS.'
    : '  Fare is estimated from route distance using the MTC stage table (~1.6 km/stage). Times: scheduled timetable, not live GPS.'))
  return out.join('\n')
}

export function renderStops(list, q) {
  if (!list.length) return red(`✖ No stops match "${q}".`)
  return list.map((s, i) => `${String(i + 1).padStart(2)}. ${s.name}  ${dim(`(${s.busRoutes} bus routes)`)}`).join('\n')
}

export function renderRoutes(list, q) {
  if (!list.length) return red(`✖ No bus route matches "${q}".`)
  const out = []
  for (const r of list) {
    out.push(bold(cyan(`Route ${r.route}`)))
    for (const v of r.variants) {
      out.push(`  ${v.from} → ${v.to}`)
      out.push(dim(`    ${v.stops} stops · ~${v.durationMins} mins end-to-end · ${v.firstBus}–${v.lastBus} · ${v.tripsPerDay} trips/day · ${v.category} · full-route fare ${rs(v.endToEndFare)}`))
    }
  }
  return out.join('\n')
}
