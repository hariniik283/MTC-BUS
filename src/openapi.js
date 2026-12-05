// Single source of truth for the API documentation.
//   buildOpenApi()  -> OpenAPI 3.0.3 object, served at /openapi.json and exported by `npm run openapi`
//   swaggerHtml()   -> the /docs page (Swagger UI loaded from a CDN, so no extra npm package is needed)
import fs from 'node:fs'
import { CATEGORIES, CONCESSIONS } from './api.js'

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

export const SWAGGER_UI_VERSION = '5.11.0' // pinned; the version used in Swagger's own install docs

export const ERROR_CODES = [
  'MISSING_PARAM', 'BAD_PARAM', 'BAD_TIME', 'BAD_CATEGORY', 'BAD_CONCESSION', 'SAME_PLACE',
  'NO_PLACE', 'NO_ROUTE', 'UNAUTHORIZED', 'RATE_LIMITED', 'TOO_LARGE', 'NOT_FOUND',
  'METHOD_NOT_ALLOWED', 'INTERNAL'
]

const ref = name => ({ $ref: `#/components/schemas/${name}` })
const errorResponse = (description, example) => ({
  description,
  content: { 'application/json': { schema: ref('Error'), example } }
})
const err = (error, message) => ({ ok: false, error, message })

// ---------- a real response (kept short) used as the documentation example ----------
const BUS_LEG_EXAMPLE = {
  type: 'bus', route: '18A R', direction: 'Kilambakkam TO  Royapuram', towards: 'Royapuram terminus',
  board: 'Tambaram West Bus Stand', alight: 'Chromepet', departs: '10:01', arrives: '10:07',
  rideMins: 6, stops: 3, distanceKm: 4.4, stages: 3, busCategory: 'Ordinary', mixedFleet: true, fare: 7,
  fareByType: { ordinary: 7, express: 10, deluxe: 15, ac: 20 }, fareExact: false,
  fareNote: 'Estimated from 4.4 km route distance (~1.6 km/stage)', concession: null, concessionRejected: null
}
const OPTION_EXAMPLE = {
  timeMins: 6, totalMins: 7, waitMins: 1, walkMetres: 0, changes: 0, departs: '10:00', arrives: '10:07', arrMin: 607,
  fare: 7, fareRange: { min: 7, max: 20 }, fareExact: false,
  legs: [{ type: 'wait', at: 'Tambaram West Bus Stand', from: '10:00', to: '10:01', mins: 1 }, BUS_LEG_EXAMPLE],
  id: '2382:6:9'
}
const JOURNEY_EXAMPLE = {
  ok: true,
  summary: {
    from: 'Tambaram West Bus Stand', to: 'Chromepet', time: '6 mins', fare: '₹7', timeMins: 6, fareRs: 7,
    totalMins: 7, departs: '10:00', arrives: '10:07', changes: 0, fareExact: false
  },
  from: { query: 'Tambaram', name: 'Tambaram West Bus Stand', exactMatch: false, stopsConsidered: 8, otherMatches: ['Tambaram Sanatorium B.T', 'Tambaram Railway Station'] },
  to: { query: 'Chromepet', name: 'Chromepet', exactMatch: true, stopsConsidered: 2, otherMatches: ['Chromepet Mit Gate'] },
  leaveAt: '10:00', leaveAtMin: 600, timezone: 'Asia/Kolkata', widenedSearch: false, dataVersion: '2026-03-30',
  best: OPTION_EXAMPLE, options: [OPTION_EXAMPLE],
  fareSource: 'Official MTC Stage-Wise Fare Table — G.O. (Ms.) No. 48, Transport (E1) Dept., Dated 28.01.2018 (Effective 29-01-2018) — https://mtcbus.tn.gov.in/Home/fares'
}

const rateHeaders = {
  'X-RateLimit-Limit': { $ref: '#/components/headers/X-RateLimit-Limit' },
  'X-RateLimit-Remaining': { $ref: '#/components/headers/X-RateLimit-Remaining' }
}

const journeyParams = [
  { name: 'from', in: 'query', required: true, description: 'Starting bus stop or place. Typos and common names (T Nagar, CMBT, Central, Airport) are understood.', schema: { type: 'string', minLength: 1, maxLength: 100 }, example: 'Tambaram' },
  { name: 'to', in: 'query', required: true, description: 'Destination bus stop or place.', schema: { type: 'string', minLength: 1, maxLength: 100 }, example: 'Broadway' },
  { name: 'time', in: 'query', required: false, description: 'Departure time, 24-hour **HH:MM**, Indian Standard Time. Default: the current time in Chennai.', schema: { type: 'string', pattern: '^([01]?[0-9]|2[0-3]):[0-5][0-9]$' }, example: '09:30' },
  { name: 'category', in: 'query', required: false, description: 'Price the trip for one bus type instead of the inferred one.', schema: { type: 'string', enum: CATEGORIES } },
  { name: 'concession', in: 'query', required: false, description: '`women_free` = free travel for women on Ordinary/Pink/Small buses (Vidiyal Payanam).', schema: { type: 'string', enum: CONCESSIONS } },
  { name: 'limit', in: 'query', required: false, description: 'How many options to return.', schema: { type: 'integer', minimum: 1, maximum: 10, default: 3 } }
]

const journeyResponses = {
  200: {
    description: 'A journey was found. `summary` has the headline answer; `best` and `options` have the full detail.',
    headers: rateHeaders,
    content: { 'application/json': { schema: ref('JourneyResponse'), example: JOURNEY_EXAMPLE } }
  },
  400: errorResponse('Missing or invalid input (`MISSING_PARAM`, `BAD_PARAM`, `BAD_TIME`, `BAD_CATEGORY`, `BAD_CONCESSION`, `SAME_PLACE`).', err('BAD_TIME', 'Invalid time "99:99". Use HH:MM (24-hour), e.g. 09:30.')),
  401: errorResponse('API key missing or wrong (only when the server has `API_KEY` set).', err('UNAUTHORIZED', 'Missing or invalid X-API-Key header.')),
  404: errorResponse('`NO_PLACE`: no stop matches the text. `NO_ROUTE`: no bus connection within 2 hours of the departure time (very common late at night).', err('NO_ROUTE', 'No MTC bus connection found from "Broadway" to "Adyar (Depot)" within 2 hours of 23:30 (max 2 changes). Try another time with --time HH:MM, or a nearby stop name.')),
  413: errorResponse('POST body larger than 10 KB.', err('TOO_LARGE', 'Body must be under 10240 bytes.')),
  429: {
    description: 'Too many requests from this IP address. Wait for `Retry-After` seconds.',
    headers: { 'Retry-After': { $ref: '#/components/headers/Retry-After' } },
    content: { 'application/json': { schema: ref('Error'), example: err('RATE_LIMITED', 'Too many requests. Try again in 42s.') } }
  }
}

/**
 * @param {{ publicUrl?: string, apiKeyRequired?: boolean }} opts
 *   publicUrl      — e.g. https://mtc-bus-api.onrender.com (env PUBLIC_URL); added to the "Servers" drop-down.
 *   apiKeyRequired — true when the server runs with API_KEY; shows the "Authorize" padlock in Swagger UI.
 */
export function buildOpenApi({ publicUrl = '', apiKeyRequired = false } = {}) {
  const servers = [{ url: '/', description: 'This server (works locally and when deployed)' }]
  if (publicUrl) servers.push({ url: publicUrl.replace(/\/+$/, ''), description: 'Public URL' })

  const spec = {
    openapi: '3.0.3',
    info: {
      title: 'MTC Bus API',
      version: pkg.version,
      description: [
        'Travel **time** and **fare** between two Chennai MTC bus stops.',
        '',
        '**Please note**',
        '- Times come from the **scheduled timetable** (GTFS feed, community dataset *ChennaiGTFS*), not live GPS or traffic.',
        '- Fares use the official MTC stage table (G.O. Ms. No. 48 of 2018). Only a few routes have verified stage counts; for the rest the stage count is **estimated** from distance (`fareExact: false`).',
        '- Most MTC routes run Ordinary, Deluxe and A/C buses under one number, so the headline fare is the **Ordinary** fare and `fareRange` shows the spread.',
        '- Between roughly 23:00 and 03:00 there are very few scheduled trips, so `NO_ROUTE` is common then.',
        '- Limits: 60 requests per minute per IP (default), and `from`/`to` up to 100 characters.'
      ].join('\n')
    },
    servers,
    tags: [
      { name: 'Journey', description: 'Time and fare between two stops' },
      { name: 'Lookup', description: 'Find stop names and bus routes' },
      { name: 'System', description: 'Health and discovery' }
    ],
    paths: {
      '/api/journey': {
        get: {
          tags: ['Journey'],
          operationId: 'getJourney',
          summary: 'How long and how much from stop A to stop B?',
          description: 'Returns the best option (earliest arrival, with a small penalty per bus change) plus alternatives. Direct buses and up to 2 changes are considered.',
          parameters: journeyParams,
          responses: journeyResponses
        },
        post: {
          tags: ['Journey'],
          operationId: 'postJourney',
          summary: 'Same as GET, with a JSON body',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: ref('JourneyRequest'),
                example: { from: 'Koyambedu', to: 'Adyar', time: '08:00', limit: 2, concession: 'women_free' }
              }
            }
          },
          responses: journeyResponses
        }
      },
      '/api/stops': {
        get: {
          tags: ['Lookup'],
          operationId: 'searchStops',
          summary: 'Search bus-stop names',
          description: 'Use this to find the exact spelling of a stop. Results are ranked by match quality, then by how many bus routes serve the stop.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'Text to search for.', schema: { type: 'string', minLength: 1, maxLength: 100 }, example: 'pondy' },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 25, default: 10 } }
          ],
          responses: {
            200: {
              description: 'Matching stops (may be an empty list).',
              headers: rateHeaders,
              content: { 'application/json': { schema: ref('StopsResponse'), example: { ok: true, query: 'pondy', count: 1, stops: [{ name: 'Pondy Bazar Globus', busRoutes: 16, stopPoints: 2 }] } } }
            },
            400: errorResponse('`q` is missing or too long.', err('MISSING_PARAM', '"q" is required.')),
            401: journeyResponses[401],
            429: journeyResponses[429]
          }
        }
      },
      '/api/routes': {
        get: {
          tags: ['Lookup'],
          operationId: 'searchRoutes',
          summary: 'Look up a bus number',
          description: 'Lists every variant (direction) of routes whose number starts with `q`, with first/last bus and the full-route fare. Leave `q` empty to list the first 30 route numbers.',
          parameters: [{ name: 'q', in: 'query', required: false, description: 'Bus number or prefix, e.g. `21G` or `70`.', schema: { type: 'string', maxLength: 100 }, example: '21G' }],
          responses: {
            200: {
              description: 'Matching routes (may be an empty list). Large: each variant lists all its stop names.',
              headers: rateHeaders,
              content: { 'application/json': { schema: ref('RoutesResponse') } }
            },
            400: errorResponse('`q` is too long.', err('BAD_PARAM', '"q" is too long (max 100 characters)')),
            401: journeyResponses[401],
            429: journeyResponses[429]
          }
        }
      },
      '/health': {
        get: {
          tags: ['System'],
          operationId: 'health',
          summary: 'Is the server up?',
          description: 'Never needs an API key and is not rate limited. Used by hosting platforms as a health check.',
          security: [],
          responses: {
            200: {
              description: 'Server is running.',
              content: { 'application/json': { schema: ref('Health'), example: { status: 'ok', dataVersion: '2026-03-30', stops: 5546, routePatterns: 3862, uptimeSeconds: 1234 } } }
            }
          }
        }
      },
      '/': {
        get: {
          tags: ['System'],
          operationId: 'index',
          summary: 'Short description and list of endpoints',
          security: [],
          responses: {
            200: { description: 'Endpoint index.', headers: rateHeaders, content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } }
          }
        }
      }
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key', description: 'Only needed when the server is started with an `API_KEY`.' }
      },
      headers: {
        'X-RateLimit-Limit': { description: 'Requests allowed per minute per IP.', schema: { type: 'integer' } },
        'X-RateLimit-Remaining': { description: 'Requests left in the current minute.', schema: { type: 'integer' } },
        'Retry-After': { description: 'Seconds to wait before trying again.', schema: { type: 'integer' } }
      },
      schemas: {
        JourneyRequest: {
          type: 'object',
          required: ['from', 'to'],
          properties: {
            from: { type: 'string', maxLength: 100, example: 'Koyambedu' },
            to: { type: 'string', maxLength: 100, example: 'Adyar' },
            time: { type: 'string', pattern: '^([01]?[0-9]|2[0-3]):[0-5][0-9]$', example: '08:00' },
            category: { type: 'string', enum: CATEGORIES },
            concession: { type: 'string', enum: CONCESSIONS },
            limit: { type: 'integer', minimum: 1, maximum: 10, default: 3 }
          }
        },
        Error: {
          type: 'object',
          required: ['ok', 'error', 'message'],
          additionalProperties: true,
          description: 'Every failure has this shape. `NO_ROUTE` also repeats `from`, `to` and `leaveAt`; `NO_PLACE` adds `which` (`from` or `to`).',
          properties: {
            ok: { type: 'boolean', enum: [false] },
            error: { type: 'string', enum: ERROR_CODES },
            message: { type: 'string' },
            which: { type: 'string', enum: ['from', 'to'] },
            from: ref('PlaceMatch'),
            to: ref('PlaceMatch'),
            leaveAt: { type: 'string' },
            leaveAtMin: { type: 'integer' },
            timezone: { type: 'string' }
          }
        },
        PlaceMatch: {
          type: 'object',
          required: ['query', 'name', 'exactMatch', 'stopsConsidered', 'otherMatches'],
          properties: {
            query: { type: 'string', description: 'What you typed.' },
            name: { type: 'string', description: 'The stop name it was matched to.' },
            exactMatch: { type: 'boolean', description: '`false` means the match was approximate (typo, partial name or an area).' },
            stopsConsidered: { type: 'integer', description: 'How many physical stops were searched (an area can include several).' },
            otherMatches: { type: 'array', items: { type: 'string' }, description: 'Other stop names that also matched.' }
          }
        },
        Summary: {
          type: 'object',
          required: ['from', 'to', 'time', 'fare', 'timeMins', 'fareRs', 'totalMins', 'departs', 'arrives', 'changes', 'fareExact'],
          properties: {
            from: { type: 'string' },
            to: { type: 'string' },
            time: { type: 'string', description: 'Time spent **on the bus**, ready to display.', example: '54 mins' },
            fare: { type: 'string', description: 'Total fare, ready to display.', example: '₹20' },
            timeMins: { type: 'integer', description: 'Minutes riding buses (all legs).' },
            fareRs: { type: 'number', description: 'Total fare in rupees. 0 for free-travel concessions.' },
            totalMins: { type: 'integer', description: 'Door-to-door minutes from the requested time, including waiting and walking.' },
            departs: { type: 'string', description: 'Requested departure time, HH:MM.' },
            arrives: { type: 'string', description: 'Arrival time, HH:MM (IST).' },
            changes: { type: 'integer', description: 'Number of bus changes (0 = direct).' },
            fareExact: { type: 'boolean', description: '`false` if any leg uses an estimated stage count.' }
          }
        },
        FareByType: {
          type: 'object',
          nullable: true,
          description: 'What this leg would cost on each bus type. Useful on mixed-fleet routes.',
          properties: {
            ordinary: { type: 'number' }, express: { type: 'number' }, deluxe: { type: 'number' }, ac: { type: 'number' }
          }
        },
        BusLeg: {
          type: 'object',
          required: ['type', 'route', 'board', 'alight', 'departs', 'arrives', 'rideMins', 'stops', 'fare'],
          properties: {
            type: { type: 'string', enum: ['bus'] },
            route: { type: 'string', description: 'Bus number.', example: '21G' },
            direction: { type: 'string', description: 'Route description from the timetable.' },
            towards: { type: 'string', description: 'Final stop of this bus.' },
            board: { type: 'string' },
            alight: { type: 'string' },
            departs: { type: 'string', description: 'HH:MM' },
            arrives: { type: 'string', description: 'HH:MM' },
            rideMins: { type: 'integer' },
            stops: { type: 'integer', description: 'Number of stops travelled.' },
            distanceKm: { type: 'number' },
            stages: { type: 'integer', description: 'MTC fare stages used for pricing.' },
            busCategory: { type: 'string', example: 'Ordinary' },
            mixedFleet: { type: 'boolean', description: 'The route number is served by more than one bus type, so the real fare depends on which bus arrives.' },
            fare: { type: 'number', description: 'Fare for this leg in rupees.' },
            fareByType: ref('FareByType'),
            fareExact: { type: 'boolean' },
            fareNote: { type: 'string', nullable: true, description: 'How the stage count was obtained.' },
            concession: { type: 'string', nullable: true, description: 'Concession applied to this leg, if any.' },
            concessionRejected: { type: 'string', nullable: true, description: 'Why a requested concession was not applied.' }
          }
        },
        WalkLeg: {
          type: 'object',
          required: ['type', 'from', 'to', 'metres', 'mins'],
          properties: {
            type: { type: 'string', enum: ['walk'] },
            from: { type: 'string' }, to: { type: 'string' },
            metres: { type: 'integer' }, mins: { type: 'integer' }
          }
        },
        WaitLeg: {
          type: 'object',
          required: ['type', 'at', 'from', 'to', 'mins'],
          properties: {
            type: { type: 'string', enum: ['wait'] },
            at: { type: 'string', description: 'Stop where you wait.' },
            from: { type: 'string', description: 'HH:MM' }, to: { type: 'string', description: 'HH:MM' },
            mins: { type: 'integer' }
          }
        },
        Leg: {
          description: 'One step of the journey. Look at `type` to know which shape it is.',
          oneOf: [ref('BusLeg'), ref('WalkLeg'), ref('WaitLeg')],
          discriminator: { propertyName: 'type', mapping: { bus: '#/components/schemas/BusLeg', walk: '#/components/schemas/WalkLeg', wait: '#/components/schemas/WaitLeg' } }
        },
        Option: {
          type: 'object',
          required: ['timeMins', 'totalMins', 'waitMins', 'walkMetres', 'changes', 'departs', 'arrives', 'arrMin', 'fare', 'fareRange', 'fareExact', 'legs', 'id'],
          properties: {
            timeMins: { type: 'integer', description: 'Minutes riding buses.' },
            totalMins: { type: 'integer', description: 'Minutes from the requested time until arrival.' },
            waitMins: { type: 'integer' },
            walkMetres: { type: 'integer' },
            changes: { type: 'integer' },
            departs: { type: 'string' },
            arrives: { type: 'string' },
            arrMin: { type: 'integer', description: 'Arrival as minutes since midnight (can exceed 1440 after midnight).' },
            fare: { type: 'number', description: 'Total fare in rupees.' },
            fareRange: { type: 'object', nullable: true, description: 'Lowest and highest total fare across bus types, when the route is mixed-fleet.', properties: { min: { type: 'number' }, max: { type: 'number' } } },
            fareExact: { type: 'boolean' },
            legs: { type: 'array', items: ref('Leg') },
            id: { type: 'string', description: 'Internal identifier of the bus sequence.' }
          }
        },
        JourneyResponse: {
          type: 'object',
          required: ['ok', 'summary', 'from', 'to', 'leaveAt', 'best', 'options'],
          properties: {
            ok: { type: 'boolean', enum: [true] },
            summary: ref('Summary'),
            from: ref('PlaceMatch'),
            to: ref('PlaceMatch'),
            leaveAt: { type: 'string', description: 'Departure time used, HH:MM.' },
            leaveAtMin: { type: 'integer' },
            timezone: { type: 'string', example: 'Asia/Kolkata' },
            widenedSearch: { type: 'boolean', description: '`true` if no service ran between the exact stops, so same-named nearby stops were included.' },
            dataVersion: { type: 'string', description: 'Date of the timetable data.' },
            best: ref('Option'),
            options: { type: 'array', items: ref('Option'), description: 'Best first. Options that arrive over an hour later than the best are left out.' },
            fareSource: { type: 'string' }
          }
        },
        StopsResponse: {
          type: 'object',
          required: ['ok', 'query', 'count', 'stops'],
          properties: {
            ok: { type: 'boolean', enum: [true] },
            query: { type: 'string' },
            count: { type: 'integer' },
            stops: {
              type: 'array',
              items: {
                type: 'object',
                required: ['name', 'busRoutes', 'stopPoints'],
                properties: {
                  name: { type: 'string' },
                  busRoutes: { type: 'integer', description: 'How many bus numbers serve it.' },
                  stopPoints: { type: 'integer', description: 'Physical stops sharing this name (e.g. both sides of the road).' }
                }
              }
            }
          }
        },
        RouteVariant: {
          type: 'object',
          required: ['direction', 'from', 'to', 'stops', 'durationMins', 'firstBus', 'lastBus', 'tripsPerDay', 'category', 'endToEndFare', 'stopNames'],
          properties: {
            direction: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
            stops: { type: 'integer' }, durationMins: { type: 'integer', description: 'End-to-end scheduled minutes.' },
            firstBus: { type: 'string' }, lastBus: { type: 'string' }, tripsPerDay: { type: 'integer' },
            category: { type: 'string' }, endToEndFare: { type: 'number' },
            stopNames: { type: 'array', items: { type: 'string' } }
          }
        },
        RoutesResponse: {
          type: 'object',
          required: ['ok', 'query', 'count', 'routes'],
          properties: {
            ok: { type: 'boolean', enum: [true] },
            query: { type: 'string' },
            count: { type: 'integer' },
            routes: { type: 'array', items: { type: 'object', required: ['route', 'variants'], properties: { route: { type: 'string' }, variants: { type: 'array', items: ref('RouteVariant') } } } }
          }
        },
        Health: {
          type: 'object',
          required: ['status', 'dataVersion', 'stops', 'routePatterns', 'uptimeSeconds'],
          properties: {
            status: { type: 'string', enum: ['ok'] },
            dataVersion: { type: 'string' }, stops: { type: 'integer' },
            routePatterns: { type: 'integer' }, uptimeSeconds: { type: 'integer' }
          }
        }
      }
    }
  }
  if (apiKeyRequired) spec.security = [{ ApiKeyAuth: [] }]
  return spec
}

/** HTML for /docs. Swagger UI comes from a CDN; the spec comes from this server at /openapi.json. */
export function swaggerHtml() {
  const v = SWAGGER_UI_VERSION
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>MTC Bus API – Documentation</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@${v}/swagger-ui.css">
  <style>body { margin: 0; }</style>
</head>
<body>
  <div id="swagger-ui"></div>
  <noscript>This page needs JavaScript. The raw specification is at <a href="/openapi.json">/openapi.json</a>.</noscript>
  <script src="https://unpkg.com/swagger-ui-dist@${v}/swagger-ui-bundle.js" crossorigin></script>
  <script>
    window.onload = function () {
      if (!window.SwaggerUIBundle) {
        document.getElementById('swagger-ui').innerHTML =
          '<p style="font-family:sans-serif;padding:24px">Could not load Swagger UI from unpkg.com (blocked network or CDN outage). ' +
          'Open <a href="/openapi.json">/openapi.json</a> in <a href="https://editor.swagger.io/">editor.swagger.io</a> instead.</p>';
        return;
      }
      window.ui = SwaggerUIBundle({
        url: '/openapi.json',
        dom_id: '#swagger-ui',
        deepLinking: true,
        docExpansion: 'list',
        persistAuthorization: true
      });
    };
  </script>
</body>
</html>`
}
