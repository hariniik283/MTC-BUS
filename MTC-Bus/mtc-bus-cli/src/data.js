// Loads the MTC bus dataset and builds name indexes + a forgiving place-name resolver.
import fs from 'node:fs'

export const DATA_FILE = new URL('../data/bus_data.json', import.meta.url)

// popular local names -> actual MTC stop names (all in the same neighbourhood)
const ALIASES = {
  'T Nagar': ['Power House T Nagar', 'Pondy Bazaar', 'Panagal Park'],
  'Thyagaraya Nagar': ['Power House T Nagar', 'Pondy Bazaar', 'Panagal Park'],
  'Pondy Bazaar': ['Pondy Bazaar', 'Pondy Bazar'],
  'CMBT': ['M.G.R.Koyambedu Bus Terminus'],
  'Koyambedu Bus Stand': ['M.G.R.Koyambedu Bus Terminus'],
  'Chennai Central': ['Mgr Central Railway Station', 'M.G.R.Central', 'MGR CHENNAI CENTRAL'],
  'Central': ['Mgr Central Railway Station', 'M.G.R.Central', 'MGR CHENNAI CENTRAL'],
  'Central Station': ['Mgr Central Railway Station', 'M.G.R.Central', 'MGR CHENNAI CENTRAL'],
  'Airport': ['Meeanambakkam International Airport', 'Thirusoolam National Airport'],
  'Chennai Airport': ['Meeanambakkam International Airport', 'Thirusoolam National Airport']
}

export function loadData(file = DATA_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

// ---------- text helpers ----------
export const norm = s =>
  String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function lev(a, b, max = 99) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, cur[j])
    }
    if (rowMin > max) return max + 1
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j]
  }
  return prev[b.length]
}

export function createPlaces(D) {
  const S = D.s
  const R = D.r

  // how many distinct bus numbers serve each stop id
  const routesAt = S.map(() => new Set())
  R.forEach(r => r[2].forEach(si => routesAt[si].add(r[0])))

  // group stop ids by (lower-case) name — one "place" can have several physical stops
  const groups = new Map()
  S.forEach((s, id) => {
    const key = norm(s[0])
    if (!key) return
    if (!groups.has(key)) groups.set(key, { key, compact: key.replace(/ /g, ''), name: s[0], ids: [], tokens: key.split(' ') })
    groups.get(key).ids.push(id)
  })
  const list = [...groups.values()]
  for (const g of list) g.routes = new Set(g.ids.flatMap(i => [...routesAt[i]])).size

  // single-letter words (the "T" in "T Nagar") must match a whole word, longer words may match a prefix
  const tokHit = (t, w) => (t.length === 1 ? w === t : w.startsWith(t))

  function score(q, qc, qt, g) {
    if (g.key === q) return 100
    if (g.compact === qc) return 95
    if (g.key.startsWith(q + ' ')) return 85
    if (g.key.startsWith(q)) return 80
    if (qt.every(t => g.tokens.some(w => tokHit(t, w)))) return 70
    if ((' ' + g.key + ' ').includes(' ' + q + ' ')) return 65
    if (qc.length >= 4 && g.compact.includes(qc)) return 60
    if (qt.every(t => t.length > 1 && g.key.includes(t))) return 50
    return 0
  }

  // well-known places whose bus-stop names look nothing like what people type
  const aliasMap = new Map(
    Object.entries(ALIASES).map(([k, names]) => [norm(k), names.map(n => groups.get(norm(n))).filter(Boolean)])
  )

  /** Returns best matching places for free text, best first. */
  function search(text, limit = 8) {
    const q = norm(text)
    if (!q) return []
    const qc = q.replace(/ /g, '')
    const qt = q.split(' ')
    let hits = []
    const al = aliasMap.get(q) || aliasMap.get(qc)
    if (al?.length) {
      // an alias resolves to one *area* made of several stop names
      const ids = [...new Set(al.flatMap(g => g.ids))]
      return [{ name: al[0].name, ids, routes: Math.max(...al.map(g => g.routes)), score: 100, alias: true }]
    }
    for (const g of list) {
      const sc = score(q, qc, qt, g)
      if (sc) hits.push({ g, sc })
    }
    if (!hits.length || Math.max(...hits.map(h => h.sc)) < 50) {
      // typo tolerance
      const maxD = Math.max(1, Math.min(3, Math.floor(qc.length / 4)))
      for (const g of list) {
        let d = lev(qc, g.compact, maxD)
        if (qt.length === 1) for (const w of g.tokens) d = Math.min(d, lev(qc, w, maxD))
        if (d <= maxD) hits.push({ g, sc: 40 - d })
      }
    }
    hits.sort((a, b) => b.sc - a.sc || b.g.routes - a.g.routes || a.g.name.length - b.g.name.length)
    return hits.slice(0, limit).map(h => ({ name: h.g.name, ids: h.g.ids, routes: h.g.routes, score: h.sc }))
  }

  /** All places that share the best match's "family" (used as a fallback when the exact stop has no service). */
  function expand(text, limit = 10) {
    const q = norm(text)
    const hits = search(text, 60).filter(h => h.score >= 60 || norm(h.name).includes(q))
    return hits.slice(0, limit)
  }

  return { search, expand, groups: list, routesAt }
}
