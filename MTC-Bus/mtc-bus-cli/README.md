# MTC Bus CLI

[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-node:test-blue)](test)

**Chennai MTC bus route, travel-time, and fare lookup for the terminal, web UI, or HTTP.**

Type a starting stop and a destination stop (or call it over HTTP, see below) → get **how many minutes the bus takes** and **the fare**.
The integrated web UI is served by the API at `http://localhost:3000/`. **No `npm install`** is required (zero dependencies). Pure Node.js.

Data: Chennai MTC bus timetable (GTFS feed `2026-03-30`: 3,862 route patterns, 5,546 stops)
and the official MTC stage-wise fare table (G.O. Ms. No. 48, Transport Dept., 28-01-2018).

## Features

- Find the quickest direct or 1–2-change bus journey
- Get scheduled riding time, waiting time, walking time, and fare
- Search stops with aliases and typo-tolerant matching
- Look up a bus number alone to view its route directions, stops, schedules, and full-route fare
- Choose a bus category or an available concession
- Use the CLI interactively or with JSON output for scripts
- Search real MTC stops and bus routes in the responsive web UI
- Compare Ordinary, A/C, and Deluxe fares from the journey API
- Run a zero-dependency HTTP API with Swagger UI and OpenAPI 3.0.3
- Apply optional API-key protection, CORS, rate limiting, and public server URLs

## Requirements
Node.js **18 or newer** (check with `node --version`). Nothing else.

## Installation

### Run from source

```bash
git clone https://github.com/hariniik283/mtc-bus-cli.git
cd mtc-bus-cli
node bin/mtc.js --help
```

No dependency installation is required. This project uses only Node.js built-in modules.

### Install as a global CLI

```bash
npm install -g .
mtc "Tambaram" "Broadway"
```

The package name and executable are both `mtc`.

## Run

```bash
cd mtc-bus-cli
node bin/mtc.js
```

It asks:

```
From: Tambaram
To  : Broadway
```

and prints:

```
  time : "54 mins"   (on the bus)
  fare : "₹20"   (₹20–₹60 depending on bus type)
```

followed by the bus number, boarding/alighting stops, clock times, number of stops, and any change/walk.
Type `q` to quit. It keeps asking for new trips until you do.

### One-shot (acts like an API call)

```bash
node bin/mtc.js "Tambaram" "Broadway"
node bin/mtc.js "T Nagar" "Guindy" --time 18:30 --all
node bin/mtc.js "Koyambedu" "Adyar" --json          # JSON for scripts
```

### Other commands

```bash
node bin/mtc.js stops pondy        # search bus-stop names
node bin/mtc.js route 70           # show a bus route (stops, first/last bus, full-route fare)
node bin/mtc.js --help
```

### Options

| Option | Meaning |
|---|---|
| `--time HH:MM` | Departure time in IST (default: current time in Chennai) |
| `--all` | Show every alternative option, not only the best |
| `--json` | Output JSON (exit code `0` = found, `1` = no result, `2` = bad usage) |
| `--category <type>` | Price for a bus type: `ordinary`, `express`, `deluxe`, `small`, `night`, `ev_deluxe`, `ev_ac`, `pink`, `chennai_ula_vintage`, `chennai_ula_ac`, `premium` |
| `--concession <c>` | `women_free` (Vidiyal Payanam, ₹0 on Ordinary/Pink/Small), `student_pass`, `pwd_free` |

Inside interactive mode: `/time 09:30`, `/time now`, `/json`, `/help`, `q`.

## HTTP API (anyone can call it)

Start the server (still no `npm install` needed):

```bash
npm start            # or: node src/server.js
```
```
MTC Bus API running
  Local:    http://localhost:3000/
  Network:  http://192.168.1.20:3000/   (other devices on your Wi-Fi)
```

| Endpoint | Purpose |
|---|---|
| `GET /api/journey?from=Tambaram&to=Broadway&time=09:30` | time + fare (`time`, `category`, `concession`, `limit` optional) |
| `POST /api/journey` with JSON `{"from":"Tambaram","to":"Broadway"}` | same, JSON body |
| `GET /api/stops?q=pondy` | search stop names |
| `GET /api/routes?q=21G` | look up a bus number |
| `GET /api/route-fare?routeId=…&fromIndex=…&toIndex=…&category=ordinary` | fare for a selected route variant and stop segment |
| `GET /api/timetable?from=Perambur&to=Broadway` | direct bus departures over the next 24 hours |
| `GET /api/route-map?routeId=123` | stop coordinates and scheduled trips for the selected route map |
| `GET /health` | is the server up |
| `GET /api-info` | list API endpoints |
| `GET /docs` | Swagger UI (interactive documentation) |
| `GET /openapi.json` | OpenAPI 3 specification |
| `GET /` | MTC Bus Journey Finder web app |

Response (shortened):

```json
{
  "ok": true,
  "summary": { "from": "Tambaram West Bus Stand", "to": "Broadway",
               "time": "54 mins", "fare": "₹20", "timeMins": 54, "fareRs": 20,
               "totalMins": 60, "departs": "09:30", "arrives": "10:30", "changes": 0, "fareExact": false },
  "best": { "legs": [ { "route": "18A R", "board": "...", "alight": "...", "rideMins": 54, "fare": 20 } ] },
  "options": [ "...alternatives..." ]
}
```

Errors are JSON too: `400` bad/missing input, `401` bad API key, `404` no such stop / no bus found,
`429` too many requests, `500` server fault. Always check `ok`.

Call it from anywhere:

```powershell
# Windows PowerShell
Invoke-RestMethod "http://localhost:3000/api/journey?from=Tambaram&to=Broadway"
```
```js
// browser or Node 18+
const r = await fetch('http://localhost:3000/api/journey?from=Tambaram&to=Broadway')
const { summary } = await r.json()
console.log(summary.time, summary.fare)
```
```python
import requests
print(requests.get("http://localhost:3000/api/journey", params={"from": "Tambaram", "to": "Broadway"}).json()["summary"])
```

### Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | port to listen on |
| `HOST` | `0.0.0.0` | `127.0.0.1` = this PC only; `0.0.0.0` = reachable by other devices |
| `RATE_LIMIT` | `60` | max requests per minute per IP (`0` = off) |
| `API_KEY` | *(none)* | if set, callers must send header `X-API-Key: <value>` |
| `CORS_ORIGIN` | `*` | set to your website, e.g. `https://myapp.com`, to limit browser access |
| `PUBLIC_URL` | *(none)* | your public address, shown in Swagger's "Servers" list |
| `TRUST_PROXY` | off | set `1` on hosting platforms so rate limiting sees real client IPs |

PowerShell example: `$env:PORT=8080; $env:API_KEY="mysecret"; npm start`

### Swagger documentation (interactive API docs)

Once the server is running, open:

| URL | What it is |
|---|---|
| `http://localhost:3000/docs` | **Swagger UI**: read every endpoint and press **Try it out** to call it from the browser |
| `http://localhost:3000/openapi.json` | the machine-readable **OpenAPI 3.0.3** specification |

On a deployed server it is the same paths on your public address, e.g. `https://your-service.onrender.com/docs`.

How it works: `src/openapi.js` builds the spec in one place; the server serves it at `/openapi.json`, and `/docs` is a
small HTML page that loads Swagger UI (version 5.11.0) from the unpkg CDN and points it at `/openapi.json`.
No extra npm package is needed. Viewers need internet access to unpkg.com; if it is blocked, the page tells them
to open `/openapi.json` in https://editor.swagger.io instead.

* **Set `PUBLIC_URL`** (e.g. `https://your-service.onrender.com`) so your public address appears in Swagger's "Servers" drop-down.
* **With `API_KEY` set**, `/docs` and `/openapi.json` stay public, and Swagger shows an **Authorize** button where callers paste the key.
* **Export files:** `npm run openapi` writes `docs/openapi.json` and `docs/openapi.yaml` for Swagger Editor or Postman.
* **Editing the docs:** change `src/openapi.js` only. `npm test` calls the real API and fails if any response no longer
  matches the documented schema, so the docs cannot silently drift from the code.

### Deploying publicly on Render (summary)

1. Put the folder on GitHub (`git init`, `git add .`, `git commit`, `git push`).
2. Render dashboard → **New → Web Service** → pick the repo.
3. Build command `npm install`, start command `npm start`, instance type **Free**.
4. Add env var `TRUST_PROXY=1` (optionally `API_KEY`, `CORS_ORIGIN`). Deploy.
5. Test: `https://<your-service>.onrender.com/health`

`render.yaml` in this folder holds the same settings for the **Blueprint** option.
Free web services sleep after 15 minutes without traffic and take about a minute to wake.

### Making it reachable by other people

1. **Same Wi-Fi / office network:** run `npm start` and share the `Network:` address. Allow Node through
   Windows Firewall when it asks.
2. **Quick public link for testing:** run a tunnel while the server is running, e.g.
   `cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`. It gives a public `https://` URL.
   It stops working when you close it or turn off your PC.
3. **Permanent public API:** deploy to a Node host (Render, Railway, Fly.io, a VPS). Upload this folder,
   build command *none*, start command `npm start`, and set `TRUST_PROXY=1` (and `API_KEY` if you want to restrict it).
   Hosts provide HTTPS and set `PORT` for you.

Before making it public: it has rate limiting and input limits, but no user accounts. Use `API_KEY` if only
specific apps should call it, and remember the fare/time caveats below apply to every response.

## Use it as a library (inside your own Node code)

```js
import { createService } from './src/api.js'
const svc = createService()
const r = svc.journey({ from: 'Tambaram', to: 'Broadway', time: '09:30' })
console.log(r.best.timeMins, r.best.fare)   // e.g. 54  20
```

`r.best` also has `totalMins` (incl. waiting), `waitMins`, `changes`, `arrives`, and `legs[]`
(route number, board/alight stop, departs/arrives, stops, stages, fare per leg).

## How it works

1. **Place search** (`src/data.js`) — case/typo tolerant, plus aliases for names people actually use
   (`T Nagar`, `CMBT`, `Central`, `Airport`). A loose name like `Koyambedu` is treated as an *area*
   (same-named stops within ~1.2 km). An exact stop name stays a single stop.
2. **Planner** (`src/planner.js`) — timetable-based (RAPTOR-style): all direct buses plus up to 2 changes,
   walking ≤ 300 m between stops. Options are ranked by arrival time (+10 min penalty per change).
3. **Fare** (`src/fares.js`) — stage count → official MTC fare table per bus category. Night fares apply
   22:30–04:30. Fare is **exact** only for routes in the verified-stage table; otherwise it is **estimated**
   from distance (MTC describes one stage as approximately 2 km) and flagged as such.

## Things to know (accuracy)

* **`time` = scheduled in-bus riding time** from the timetable (not live GPS, not traffic). Waiting and walking
  are reported separately as `total`.
* **Mixed-fleet routes:** most MTC routes run Ordinary, Deluxe and A/C buses under one number, and the dataset
  doesn't say which bus is coming. The headline fare is the Ordinary fare; the range shows Deluxe/A/C.
  Use `--category deluxe` etc. to price a specific type.
* **Route map:** a pitched MapLibre/OpenFreeMap basemap shows 3D buildings and labeled stops. Road paths
  and simulated bus movement use OSRM road geometry between scheduled stops; they are estimates, not
  official MTC paths or live GPS. Map data attribution is shown on the map. Mixed-fleet schedules don't
  identify each trip's service type, so its marker category is shown as unconfirmed.
* Late night (≈23:00–03:00) has very few scheduled trips, so "no connection" there is often genuine.
* Metro (CMRL) and live vehicle tracking from the original project were removed on purpose (bus only).

## Tests

```bash
node --test test/*.test.js
```

Windows PowerShell may block `npm.ps1` with a script-execution policy. In that case, use the direct Node commands shown above and below:

```powershell
node bin/mtc.js "Tambaram" "Broadway"
node --test test/*.test.js
node scripts/export_openapi.js
```

To export the API specification:

```bash
node scripts/export_openapi.js
```

This writes `docs/openapi.json` and `docs/openapi.yaml`.

## Project structure

| Path | Purpose |
|---|---|
| `bin/mtc.js` | CLI entry point |
| `src/cli.js` | Interactive and one-shot CLI behavior |
| `src/api.js` | Journey service used by the CLI and HTTP server |
| `src/planner.js` | Direct and transfer route planning |
| `src/data.js` | Stop, route, alias, and timetable lookup |
| `src/fares.js` | Stage-based fare calculation |
| `src/server.js` | Node HTTP API |
| `src/openapi.js` | OpenAPI 3 specification and Swagger HTML |
| `data/` | Bus timetable and fare data |
| `docs/` | Exported OpenAPI JSON and YAML |
| `test/` | CLI, service, server, and documentation tests |

## Troubleshooting

- **No route found:** try a nearby stop name, include `--all`, or choose a different departure time.
- **Late-night journey missing:** timetable coverage is limited roughly from 23:00 to 03:00.
- **Unresolved stop:** use `node bin/mtc.js stops "<search text>"` to find the exact stop name.
- **401 Unauthorized:** set `X-API-Key: <key>` when `API_KEY` is configured on the server.
- **Port already in use:** set `PORT=8080` on Windows or start on another free port.
- **Swagger UI cannot load:** check internet access to `unpkg.com`, or open `openapi.json` in Swagger Editor.

## Contributing

Issues and pull requests are welcome. Before opening a pull request:

1. Keep changes focused and zero-dependency.
2. Update the relevant CLI, API, or OpenAPI documentation.
3. Add or update tests for changed behavior.
4. Run `node --test test/*.test.js`.

## License

MIT. See [LICENSE](LICENSE).

## Refreshing the data (optional)

See `scripts/build_data.py` (needs Python + pandas and the ChennaiGTFS repository).

## Credits
Timetable data: [ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS). Fares: MTC Chennai (https://mtcbus.tn.gov.in/Home/fares).
