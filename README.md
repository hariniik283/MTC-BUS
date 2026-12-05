# Chennai MTC Bus API

[![Node.js](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](package.json)
[![OpenAPI](https://img.shields.io/badge/OpenAPI-3.0.3-6BA539)](https://mtc-bus.onrender.com/openapi.json)
[![Live API](https://img.shields.io/badge/API-live%20on%20Render-46E3B7)](https://mtc-bus.onrender.com/docs)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-node:test-blue)](test)

A Chennai **MTC bus** journey time and fare calculator, available as a **command-line application** and a **public REST API** with interactive Swagger documentation.

Give it a starting stop and a destination stop. It tells you **how many minutes the bus takes** and **what the fare is**.

The API is deployed on Render, so developers can use it through a public HTTPS URL without running the project on their own computers. Built with plain Node.js and **zero npm dependencies**.

## Live API

| Resource | URL |
|---|---|
| API Base URL | https://mtc-bus.onrender.com |
| Swagger UI | https://mtc-bus.onrender.com/docs |
| OpenAPI Specification (JSON) | https://mtc-bus.onrender.com/openapi.json |
| Health Check | https://mtc-bus.onrender.com/health |
| Journey (example) | https://mtc-bus.onrender.com/api/journey?from=Tambaram&to=Broadway |
| Stop search (example) | https://mtc-bus.onrender.com/api/stops?q=pondy |
| Route lookup (example) | https://mtc-bus.onrender.com/api/routes?q=70 |

**Try the API:** [Open Swagger UI](https://mtc-bus.onrender.com/docs)

Swagger UI lets you explore the available endpoints, enter parameters, send requests, and inspect the JSON responses directly in your browser.

> [!NOTE]
> The API runs on Render's free plan. After about 15 minutes without traffic the service goes to sleep, so the **first request can take around a minute**. Later requests are fast.

> [!IMPORTANT]
> Times come from the **scheduled timetable**, not live GPS or traffic. Fares follow the official MTC stage table, but for most routes the number of stages is **estimated from distance**. Each response says so in `fareExact`. See [Accuracy and limits](#accuracy-and-limits).

## Features

- Finds the quickest direct bus, or a journey with up to 2 bus changes
- Returns scheduled riding time, waiting time, walking time, and fare
- Understands typos and common names such as `T Nagar`, `CMBT`, `Central`, and `Airport`
- Prices a trip for a chosen bus type, with concessions such as free travel for women
- Works as an interactive terminal program, a one-shot command, or a JSON source for scripts
- HTTP API with **Swagger UI** and an **OpenAPI 3.0.3** specification
- Optional API-key protection, CORS control, rate limiting, and a public URL setting
- Automated tests check that every API response matches the documented schema

## Quick start with the live API

No installation is needed.

**Browser:** open the [journey example](https://mtc-bus.onrender.com/api/journey?from=Tambaram&to=Broadway).

**Windows PowerShell**

```powershell
Invoke-RestMethod "https://mtc-bus.onrender.com/api/journey?from=Tambaram&to=Broadway&time=09:30"
```

**curl** (on Windows PowerShell use `curl.exe`)

```bash
curl "https://mtc-bus.onrender.com/api/journey?from=Tambaram&to=Broadway&time=09:30"
```

**JavaScript** (browser or Node 18+)

```js
const url = 'https://mtc-bus.onrender.com/api/journey?from=Tambaram&to=Broadway'
const { summary } = await (await fetch(url)).json()
console.log(summary.time, summary.fare)
```

**Python**

```python
import requests

r = requests.get(
    "https://mtc-bus.onrender.com/api/journey",
    params={"from": "Tambaram", "to": "Broadway", "time": "09:30"},
)
print(r.json()["summary"])
```

### Example response (shortened)

```json
{
  "ok": true,
  "summary": {
    "from": "Tambaram West Bus Stand",
    "to": "Chromepet",
    "time": "6 mins",
    "fare": "₹7",
    "timeMins": 6,
    "fareRs": 7,
    "totalMins": 7,
    "departs": "10:00",
    "arrives": "10:07",
    "changes": 0,
    "fareExact": false
  },
  "best": { "legs": [ { "type": "bus", "route": "18A R", "board": "Tambaram West Bus Stand", "alight": "Chromepet", "rideMins": 6, "fare": 7 } ] },
  "options": [ "...alternatives..." ]
}
```

`summary.time` is the time spent **on the bus**. `summary.totalMins` also counts waiting and walking. Always check `ok`: failures return `"ok": false` with an `error` code and a `message`.

## API reference

The full, testable reference is in [Swagger UI](https://mtc-bus.onrender.com/docs). In short:

| Endpoint | Purpose |
|---|---|
| `GET /api/journey?from=&to=&time=` | Time and fare. Optional: `time`, `category`, `concession`, `limit` |
| `POST /api/journey` | Same, with a JSON body such as `{"from":"Tambaram","to":"Broadway"}` |
| `GET /api/stops?q=pondy` | Search bus-stop names |
| `GET /api/routes?q=21G` | Look up a bus number |
| `GET /health` | Is the server up? |
| `GET /docs` | Swagger UI (interactive documentation) |
| `GET /openapi.json` | OpenAPI 3.0.3 specification |
| `GET /` | Short description and list of endpoints |

| Query parameter | Meaning |
|---|---|
| `from`, `to` | Stop names, up to 100 characters (required) |
| `time` | Departure time `HH:MM`, 24-hour, IST. Default: now in Chennai |
| `category` | Price for one bus type (see [Options](#options)) |
| `concession` | `women_free`, `student_pass`, or `pwd_free` |
| `limit` | Number of options to return, 1 to 10 (default 3) |

**Status codes:** `200` found, `400` missing or invalid input, `401` wrong API key, `404` no such stop or no bus found, `429` too many requests, `500` server fault.

## Run it on your own computer

### Requirements

Node.js **18 or newer** (check with `node --version`). Nothing else. No `npm install` is needed.

### Get the code

```bash
git clone https://github.com/hariniik283/mtc-bus-cli.git
cd mtc-bus-cli
```

### Terminal program

```bash
node bin/mtc.js
```

It asks for the two places and prints the answer:

```
From: Tambaram
To  : Broadway

  time : "54 mins"   (on the bus)
  fare : "₹20"   (₹20–₹60 depending on bus type)
```

followed by the bus number, boarding and alighting stops, clock times, number of stops, and any change or walk. Type `q` to quit. It keeps asking for new trips until you do.

**One-shot commands**

```bash
node bin/mtc.js "Tambaram" "Broadway"
node bin/mtc.js "T Nagar" "Guindy" --time 18:30 --all
node bin/mtc.js "Koyambedu" "Adyar" --json          # JSON for scripts
```

**Other commands**

```bash
node bin/mtc.js stops pondy        # search bus-stop names
node bin/mtc.js route 70           # show a bus route: stops, first/last bus, full-route fare
node bin/mtc.js --help
```

**Install as a global command (optional)**

```bash
npm install -g .
mtc "Tambaram" "Broadway"
```

#### Options

| Option | Meaning |
|---|---|
| `--time HH:MM` | Departure time in IST (default: current time in Chennai) |
| `--all` | Show every alternative option, not only the best |
| `--json` | Output JSON (exit code `0` = found, `1` = no result, `2` = bad usage) |
| `--category <type>` | Price for a bus type: `ordinary`, `express`, `deluxe`, `small`, `night`, `ev_deluxe`, `ev_ac`, `pink`, `chennai_ula_vintage`, `chennai_ula_ac`, `premium` |
| `--concession <c>` | `women_free` (Vidiyal Payanam, free on Ordinary/Pink/Small), `student_pass`, `pwd_free` |

Inside interactive mode you can type `/time 09:30`, `/time now`, `/json`, `/help`, or `q`.

### Local API server

```bash
npm start            # or: node src/server.js
```

```
MTC Bus API running
  Local:    http://localhost:3000/
  Network:  http://192.168.1.20:3000/   (other devices on your Wi-Fi)
  Docs:     http://localhost:3000/docs   (Swagger UI)
```

> [!TIP]
> If Windows PowerShell says `npm.ps1 cannot be loaded because running scripts is disabled`, use `npm.cmd start` or `node src/server.js`. Both do exactly the same thing.

#### Settings (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `0.0.0.0` | `127.0.0.1` = this PC only; `0.0.0.0` = reachable by other devices |
| `RATE_LIMIT` | `60` | Max requests per minute per IP (`0` = off) |
| `API_KEY` | *(none)* | If set, callers must send the header `X-API-Key: <value>` |
| `CORS_ORIGIN` | `*` | Set to your website, e.g. `https://myapp.com`, to limit browser access |
| `PUBLIC_URL` | *(none)* | Your public address, shown in Swagger's "Servers" list |
| `TRUST_PROXY` | off | Set `1` on hosting platforms so rate limiting sees real client IPs |

PowerShell example: `$env:PORT=8080; $env:API_KEY="mysecret"; node src/server.js`

### Use it as a library

```js
import { createService } from './src/api.js'

const svc = createService()
const r = svc.journey({ from: 'Tambaram', to: 'Broadway', time: '09:30' })
console.log(r.best.timeMins, r.best.fare)
```

`r.best` also has `totalMins` (including waiting), `waitMins`, `changes`, `arrives`, and `legs[]` with the route number, board and alight stops, times, number of stops, fare stages, and fare for each leg.

## Swagger documentation

| URL | What it is |
|---|---|
| `/docs` | **Swagger UI**: read every endpoint and press **Try it out** to call it from the browser |
| `/openapi.json` | The machine-readable **OpenAPI 3.0.3** specification |

On your own computer these are `http://localhost:3000/docs` and `http://localhost:3000/openapi.json`. On the live API they are the links in the [Live API](#live-api) table.

How it works: `src/openapi.js` builds the specification in one place. The server serves it at `/openapi.json`, and `/docs` is a small HTML page that loads Swagger UI 5.11.0 from the unpkg CDN and points it at `/openapi.json`. No extra npm package is needed. Viewers need internet access to unpkg.com. If it is blocked, the page says so and suggests opening `/openapi.json` in [Swagger Editor](https://editor.swagger.io/).

- **`PUBLIC_URL`** adds your public address to Swagger's "Servers" drop-down.
- **With `API_KEY` set**, `/docs` and `/openapi.json` stay public, and Swagger shows an **Authorize** button where callers paste the key.
- **Export files:** `node scripts/export_openapi.js` writes `docs/openapi.json` and `docs/openapi.yaml` for Swagger Editor or Postman.
- **Editing the docs:** change `src/openapi.js` only. The tests call the real API and fail if any response stops matching the documented schema, so the documentation cannot drift from the code.

## Deployment

The live API runs on [Render](https://render.com) from this repository.

| Setting | Value |
|---|---|
| Runtime | Node |
| Build command | `npm install` (instant, there are no dependencies) |
| Start command | `npm start` |
| Instance type | Free |
| Health check path | `/health` |
| Environment variables | `TRUST_PROXY=1`, `PUBLIC_URL=https://mtc-bus.onrender.com` (optionally `API_KEY`, `CORS_ORIGIN`) |

`render.yaml` in this repository holds the same settings for Render's **Blueprint** option.

**Updating the live API:** commit and push to the `main` branch. Render redeploys automatically unless Auto-Deploy has been turned off.

```bash
git add .
git commit -m "Describe the change"
git push
```

**Other hosts** (Railway, Fly.io, a VPS) work the same way: run `npm start` and set `PORT` as the host requires.

**Other ways to share a local server:** devices on the same Wi-Fi can use the `Network:` address printed at startup. For a temporary public link use a tunnel such as `ngrok http 3000` or `cloudflared tunnel --url http://localhost:3000`. It stops working when you close it or turn off your PC.

> [!WARNING]
> The API has rate limiting and input limits but no user accounts. If only certain apps should call it, set `API_KEY`.

## How it works

```
Request ──> server.js   key check, rate limit, input validation
        ──> data.js     typed text becomes real bus stops (typos, aliases, nearby-stop areas)
        ──> planner.js  direct buses plus up to 2 changes, walking up to 300 m between stops
        ──> fares.js    stops travelled become fare stages, then the official MTC price
        ──> JSON        summary + best option + alternatives
```

1. **Place search** (`src/data.js`) is tolerant of case and typos, and knows common names (`T Nagar`, `CMBT`, `Central`, `Airport`). A loose name like `Koyambedu` is treated as an *area* (same-named stops within about 1.2 km). An exact stop name stays a single stop.
2. **Planner** (`src/planner.js`) is timetable-based (RAPTOR-style). Options are ranked by arrival time, with a 10-minute penalty per change. Options that arrive over an hour after the best one are hidden.
3. **Fare** (`src/fares.js`) converts the stage count into the official MTC fare for the bus category. Night fares apply from 22:30 to 04:30.

## Accuracy and limits

- **Time is the scheduled riding time** from the timetable. It is not live GPS and does not reflect traffic. Waiting and walking are reported separately in `totalMins`.
- **Data source:** the stop and timetable data comes from the community-compiled [ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS) dataset (feed `2026-03-30`: 3,862 route patterns, 5,546 stops). It is a snapshot stored in `data/bus_data.json`, not a live MTC feed, and it does not update itself.
- **Fares** use the official MTC stage-wise table (G.O. Ms. No. 48, Transport Department, 28-01-2018). Check [mtcbus.tn.gov.in/Home/fares](https://mtcbus.tn.gov.in/Home/fares) for any later revision.
- **Exact or estimated:** the fare is exact only for routes with verified stage counts. For all others it is estimated from route distance (about 1.6 km per stage), and `fareExact` is `false`.
- **Mixed-fleet routes:** most MTC routes run Ordinary, Deluxe, and A/C buses under one number, and the data does not say which bus is coming. The headline fare is the Ordinary fare, and `fareRange` shows the spread. Use `category=deluxe` and similar to price a specific type.
- **Late night:** between about 23:00 and 03:00 there are very few scheduled trips, so "no route found" is often genuine.
- **Scope:** bus only. Metro (CMRL) and live vehicle tracking from the original project were removed on purpose.

## Tests

```bash
node --test test/*.test.js
```

The tests cover fare rules, place search, journey planning, the CLI, the HTTP server (rate limit, API key, CORS), and a contract check that every real API response matches the OpenAPI schema.

## Project structure

| Path | Purpose |
|---|---|
| `bin/mtc.js` | CLI entry point |
| `src/cli.js` | Interactive and one-shot CLI behavior |
| `src/api.js` | Journey service used by the CLI and the HTTP server |
| `src/planner.js` | Direct and transfer route planning |
| `src/data.js` | Stop, alias, and timetable lookup |
| `src/fares.js` | Stage-based fare calculation |
| `src/server.js` | Node HTTP API |
| `src/openapi.js` | OpenAPI specification and Swagger HTML |
| `scripts/export_openapi.js` | Writes `docs/openapi.json` and `docs/openapi.yaml` |
| `scripts/build_data.py` | Rebuilds the timetable data (optional) |
| `data/` | Bus timetable and fare data |
| `docs/` | Exported OpenAPI JSON and YAML |
| `test/` | CLI, service, server, and documentation tests |
| `render.yaml` | Render deployment settings |

## Troubleshooting

| Problem | What to do |
|---|---|
| `node` is not recognized | Install Node.js 18+ from nodejs.org, then close and reopen PowerShell |
| `npm.ps1 cannot be loaded` | Use `npm.cmd start` or `node src/server.js` |
| First request to the live API is slow | The free plan was asleep. Wait about a minute and retry |
| `404` with `NO_PLACE` | Find the exact name with `node bin/mtc.js stops "<text>"` or `GET /api/stops?q=<text>` |
| `404` with `NO_ROUTE` | Try a nearby stop, a different `time`, or add `--all` |
| Late-night journey missing | Timetable coverage is very thin from about 23:00 to 03:00 |
| `401 Unauthorized` | The server has `API_KEY` set. Send the header `X-API-Key: <key>` |
| `429 Too Many Requests` | Wait for the number of seconds in the `Retry-After` header |
| Port already in use | Start on another port, e.g. `$env:PORT=8080` in PowerShell |
| Swagger UI is blank | Check access to `unpkg.com`, or open `/openapi.json` in Swagger Editor |

## Refreshing the data (optional)

The project ships with a ready-made `data/bus_data.json`. To rebuild it from newer GTFS data, use `scripts/build_data.py`. It needs Python, pandas, and a clone of the ChennaiGTFS repository. The steps are in the header of that script.

## Contributing

Issues and pull requests are welcome. Before opening a pull request:

1. Keep changes focused and zero-dependency.
2. Update the relevant CLI, API, or OpenAPI documentation.
3. Add or update tests for changed behavior.
4. Run `node --test test/*.test.js`.

## Credits

- Timetable data: [ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS)
- Fares: [MTC Chennai](https://mtcbus.tn.gov.in/Home/fares)

## License

MIT. See [LICENSE](LICENSE).
