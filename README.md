# MTC Bus CLI — Chennai bus travel time & fare (terminal only)

Type a starting stop and a destination stop (or call it over HTTP, see below) → get **how many minutes the bus takes** and **the fare**.
No web UI, no server, **no `npm install`** (zero dependencies). Pure Node.js.

Data: Chennai MTC bus timetable (GTFS feed `2026-03-30`: 3,862 route patterns, 5,546 stops)
and the official MTC stage-wise fare table (G.O. Ms. No. 48, Transport Dept., 28-01-2018).

## Requirements
Node.js **18 or newer** (check with `node --version`). Nothing else.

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
| `GET /health` | is the server up |
| `GET /` | list of endpoints |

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
| `TRUST_PROXY` | off | set `1` on hosting platforms so rate limiting sees real client IPs |

PowerShell example: `$env:PORT=8080; $env:API_KEY="mysecret"; npm start`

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
   from distance (~1.6 km per stage) and flagged as such.

## Things to know (accuracy)

* **`time` = scheduled in-bus riding time** from the timetable (not live GPS, not traffic). Waiting and walking
  are reported separately as `total`.
* **Mixed-fleet routes:** most MTC routes run Ordinary, Deluxe and A/C buses under one number, and the dataset
  doesn't say which bus is coming. The headline fare is the Ordinary fare; the range shows Deluxe/A/C.
  Use `--category deluxe` etc. to price a specific type.
* Late night (≈23:00–03:00) has very few scheduled trips, so "no connection" there is often genuine.
* Metro (CMRL) and live vehicle tracking from the original project were removed on purpose (bus only).

## Tests

```bash
npm test        # or: node --test test/*.test.js
```

## Refreshing the data (optional)

See `scripts/build_data.py` (needs Python + pandas and the ChennaiGTFS repository).

## Credits
Timetable data: [ChennaiGTFS](https://github.com/ungalsoththu/ChennaiGTFS). Fares: MTC Chennai (https://mtcbus.tn.gov.in/Home/fares).
