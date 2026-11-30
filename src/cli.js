import readline from 'node:readline'
import { createService, CATEGORIES, CONCESSIONS } from './api.js'
import { renderJourney, renderStops, renderRoutes, bold, dim, red, yellow } from './format.js'

const HELP = `
MTC Bus CLI — Chennai bus travel time + fare from the terminal

USAGE
  node bin/mtc.js                          interactive mode (asks From / To)
  node bin/mtc.js "<from>" "<to>"          one-shot answer
  node bin/mtc.js stops <text>             search bus stop names
  node bin/mtc.js route <number>           show a bus route (e.g. 21G, 70, 29C)

OPTIONS
  --time HH:MM        departure time in IST (default: now)
  --all               show all alternative options, not just the best
  --json              machine-readable JSON output (for scripts / other programs)
  --category <type>   fare for a bus type: ${CATEGORIES.filter(c => !['ac', 'chennai_ula'].includes(c)).join(', ')}
  --concession <c>    ${CONCESSIONS.join(' | ')}   (e.g. women_free = Vidiyal Payanam)
  -h, --help          this help

EXAMPLES
  node bin/mtc.js "Tambaram" "Broadway"
  node bin/mtc.js "T Nagar" "Guindy" --time 18:30 --all
  node bin/mtc.js "Koyambedu" "Adyar" --concession women_free --json

INTERACTIVE COMMANDS (inside interactive mode)
  /time HH:MM   set departure time      /time now   back to current time
  /json         toggle JSON output      /help       show help      q   quit
`

export function parseArgs(argv) {
  const o = { pos: [], flags: {} }
  const valueFlags = new Set(['time', 'category', 'concession', 'limit'])
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') o.flags.help = true
    else if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split(/=(.*)/s)
      if (valueFlags.has(k)) o.flags[k] = inline ?? argv[++i]
      else o.flags[k] = inline ?? true
    } else o.pos.push(a)
  }
  return o
}

// ---------- line reader that works for both typing and piped input ----------
function makeAsker() {
  const rl = readline.createInterface({ input: process.stdin, terminal: false })
  const queue = []
  let waiting = null
  let closed = false
  rl.on('line', l => { if (waiting) { const w = waiting; waiting = null; w(l) } else queue.push(l) })
  rl.on('close', () => { closed = true; if (waiting) { const w = waiting; waiting = null; w(null) } })
  const echo = l => { if (!process.stdin.isTTY && l !== null) process.stdout.write(l + '\n'); return l }
  const ask = q => {
    process.stdout.write(q)
    if (queue.length) return Promise.resolve(echo(queue.shift()))
    if (closed) return Promise.resolve(echo(null))
    return new Promise(res => { waiting = l => res(echo(l)) })
  }
  return { ask, close: () => rl.close() }
}

async function chooseCandidate(svc, ask, label, text) {
  const r = svc.resolvePlace(text)
  if (!r.chosen) return { place: null }
  if (r.exact || r.candidates.length === 1) return { place: r.chosen }
  console.log(yellow(`  "${text}" matches several stops:`))
  r.candidates.slice(0, 6).forEach((c, i) => console.log(`   ${i + 1}. ${c.name} ${dim(`(${c.routes} routes)`)}`))
  const ans = await ask(`  Pick 1-${Math.min(6, r.candidates.length)} [Enter = 1] for ${label}: `)
  if (ans === null) return { place: null, eof: true }
  const n = parseInt(ans.trim(), 10)
  return { place: r.candidates[Number.isInteger(n) && n >= 1 && n <= Math.min(6, r.candidates.length) ? n - 1 : 0] }
}

async function interactive(svc, opts) {
  const { ask, close } = makeAsker()
  const state = { time: opts.time || null, json: !!opts.json }
  console.log(bold('\nMTC Bus — Chennai travel time & fare'))
  console.log(dim(`Data: MTC GTFS ${svc.meta.dataVersion} · ${svc.meta.stops} stops · ${svc.meta.routePatterns} route patterns`))
  console.log(dim('Type a bus stop name. Commands: /time HH:MM · /json · /help · q to quit\n'))

  const readPlace = async label => {
    for (;;) {
      const t = await ask(`${label}: `)
      if (t === null) return { quit: true }
      const s = t.trim()
      if (!s) continue
      if (/^(q|quit|exit)$/i.test(s)) return { quit: true }
      if (s.startsWith('/')) {
        const [cmd, arg] = s.split(/\s+/)
        if (cmd === '/time') {
          if (!arg || arg === 'now') { state.time = null; console.log(dim('  departure time: now')) }
          else if (/^\d{1,2}:\d{2}$/.test(arg)) { state.time = arg; console.log(dim(`  departure time: ${arg} IST`)) }
          else console.log(red('  usage: /time HH:MM'))
        } else if (cmd === '/json') { state.json = !state.json; console.log(dim(`  json output: ${state.json ? 'on' : 'off'}`)) }
        else if (cmd === '/help') console.log(HELP)
        else console.log(red('  unknown command, try /help'))
        continue
      }
      const { place, eof } = await chooseCandidate(svc, ask, label.toLowerCase(), s)
      if (eof) return { quit: true }
      if (!place) {
        console.log(red(`  ✖ No stop found for "${s}".`))
        const sug = svc.searchStops(s, 5)
        if (sug.length) console.log(dim('  Did you mean: ' + sug.map(x => x.name).join(', ')))
        continue
      }
      if (place.name.toLowerCase() !== s.toLowerCase()) console.log(dim(`  → ${place.name}`))
      return { place }
    }
  }

  for (;;) {
    const a = await readPlace('From')
    if (a.quit) break
    const b = await readPlace('To  ')
    if (b.quit) break
    const res = svc.journey({ from: a.place, to: b.place, time: state.time, category: opts.category, concession: opts.concession, limit: opts.all ? 5 : 3 })
    console.log(state.json ? JSON.stringify(res, null, 2) : renderJourney(res, { all: opts.all }))
    console.log('')
  }
  close()
  console.log(dim('Bye!'))
}

export async function main(argv = process.argv.slice(2)) {
  const { pos, flags } = parseArgs(argv)
  if (flags.help) { console.log(HELP); return 0 }
  const svc = createService()

  if (pos[0] === 'stops') {
    const q = pos.slice(1).join(' ')
    if (!q) { console.error(red('usage: stops <text>')); return 2 }
    const list = svc.searchStops(q, 15)
    console.log(flags.json ? JSON.stringify(list, null, 2) : renderStops(list, q))
    return list.length ? 0 : 1
  }
  if (pos[0] === 'route' || pos[0] === 'routes') {
    const q = pos.slice(1).join(' ')
    const list = svc.searchRoutes(q)
    console.log(flags.json ? JSON.stringify(list, null, 2) : renderRoutes(list, q))
    return list.length ? 0 : 1
  }

  const opts = { time: flags.time, category: flags.category, concession: flags.concession, all: !!flags.all, json: !!flags.json }

  let [from, to] = pos[0] === 'plan' ? pos.slice(1) : pos
  if (from && !to) {
    const m = from.split(/\s+(?:to|->|→)\s+/i)
    if (m.length === 2) [from, to] = m
  }
  if (!from && !to) {
    await interactive(svc, opts)
    return 0
  }
  if (!to) { console.error(red('Please give both a starting place and a destination.\n') + 'Example: node bin/mtc.js "Tambaram" "Broadway"'); return 2 }

  const res = svc.journey({ from, to, time: opts.time, category: opts.category, concession: opts.concession, limit: opts.all ? 5 : 3 })
  if (opts.json) console.log(JSON.stringify(res, null, 2))
  else {
    console.log(renderJourney(res, { all: opts.all }))
    if (!res.ok && res.error === 'NO_PLACE') {
      const sug = svc.searchStops(res.which === 'from' ? from : to, 5)
      if (sug.length) console.log(dim('  Did you mean: ' + sug.map(x => x.name).join(', ')))
    }
  }
  return res.ok ? 0 : 1
}
