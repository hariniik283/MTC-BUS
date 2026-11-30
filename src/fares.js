import fs from 'node:fs'

export const FARES = JSON.parse(
  fs.readFileSync(new URL('../data/fares.json', import.meta.url), 'utf8')
)

const KX = Math.cos((13.05 * Math.PI) / 180)
export const distKm = (la1, lo1, la2, lo2) =>
  (Math.hypot(la1 - la2, (lo1 - lo2) * KX) * 111195) / 1000

/**
 * All 11 official MTC service categories published at https://mtcbus.tn.gov.in/Home/fares
 * (G.O. Ms. No. 48, Transport (E1) Dept., Dated 28.01.2018, effective 29-01-2018)
 */
export const OFFICIAL_MTC_CATEGORIES = [
  'ordinary',
  'express',
  'deluxe',
  'small',
  'night',
  'ev_deluxe',
  'ev_ac',
  'pink',
  'chennai_ula_vintage',
  'chennai_ula_ac',
  'premium'
]

/**
 * Normalize stop or station names for verified lookup matching
 */
function normName(s = '') {
  return String(s)
    .toLowerCase()
    .replace(/puratchi thalaivar dr\.?\s*m\.?g\.?\s*ramachandran\s*/g, 'mgr ')
    .replace(/puratchi thalaivi dr\.?\s*j\.?\s*jayalalithaa\s*/g, '')
    .replace(/\./g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Infer the MTC bus service category from route short name, long description, and departure time.
 * Distinguishes routes with an explicit single-category tag (categoryVerified: true) from
 * multi-category trunk routes that operate mixed Ordinary/Deluxe/AC fleets (isMixedFleet: true).
 */
export function inferBusCategory(routeShort = '', routeLong = '', depMin = null) {
  const s = String(routeShort).trim().toUpperCase()
  const l = String(routeLong).trim().toUpperCase()

  // Night service check: 22:30 (1350) to 04:30 (270) IST per MTC tariff rules
  if (depMin != null) {
    const tod = ((depMin % 1440) + 1440) % 1440
    if (tod >= 1350 || tod < 270) {
      return {
        inferred: 'night',
        typicalFleetCategory: 'night',
        isNightTime: true,
        isMixedFleet: false,
        categoryVerified: true,
        confidence: 'verified_time_band'
      }
    }
  }

  // Chennai Ula A/C vs Chennai Ula Vintage
  if (s.includes('ULA') || l.includes('CHENNAI ULA') || l.includes('ULA ')) {
    if (/\b(AC|A\/C)\b/.test(s) || /\b(AC|A\/C)\b/.test(l)) {
      return {
        inferred: 'chennai_ula_ac',
        typicalFleetCategory: 'chennai_ula_ac',
        isNightTime: false,
        isMixedFleet: false,
        categoryVerified: true,
        confidence: 'verified_route_tag'
      }
    }
    return {
      inferred: 'chennai_ula_vintage',
      typicalFleetCategory: 'chennai_ula_vintage',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Pink services (Women's special ordinary)
  if (/\bPINK\b/.test(s) || /\bPINK\b/.test(l)) {
    return {
      inferred: 'pink',
      typicalFleetCategory: 'pink',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Premium point-to-point executive services
  if (/\b(PREMIUM|PRM)\b/.test(s) || /\bPREMIUM\b/.test(l)) {
    return {
      inferred: 'premium',
      typicalFleetCategory: 'premium',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // E/V AC vs E/V Deluxe
  if (/\bEV\b|\bE\/V\b|\bELECTRIC\b/.test(s) || /\bEV\b|\bE\/V\b|\bELECTRIC\b/.test(l)) {
    if (/\b(AC|A\/C)\b/.test(s) || /\b(AC|A\/C)\b/.test(l)) {
      return {
        inferred: 'ev_ac',
        typicalFleetCategory: 'ev_ac',
        isNightTime: false,
        isMixedFleet: false,
        categoryVerified: true,
        confidence: 'verified_route_tag'
      }
    }
    return {
      inferred: 'ev_deluxe',
      typicalFleetCategory: 'ev_deluxe',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Volvo / AC services
  if (/\b(AC|A\/C|VOLVO)\b/.test(s) || /\b(AC|A\/C|VOLVO)\b/.test(l)) {
    return {
      inferred: 'ac',
      typicalFleetCategory: 'ev_ac',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Small Bus feeder routes (S-series)
  if (/^S\d+/i.test(s) || l.includes('SMALL BUS')) {
    return {
      inferred: 'small',
      typicalFleetCategory: 'small',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Explicit Deluxe services (DLX or D-series like D70)
  if (/\b(DLX|DELUXE)\b/.test(s) || /\b(DLX|DELUXE)\b/.test(l) || /^D\d+/i.test(s)) {
    return {
      inferred: 'deluxe',
      typicalFleetCategory: 'deluxe',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Express / LSS services (X suffix, EXP, LSS)
  if (
    /[0-9]X$/i.test(s) ||
    /\b(EXP|EXPRESS|LSS)\b/.test(s) ||
    /\b(EXP|EXPRESS|LSS)\b/.test(l)
  ) {
    return {
      inferred: 'express',
      typicalFleetCategory: 'express',
      isNightTime: false,
      isMixedFleet: false,
      categoryVerified: true,
      confidence: 'verified_route_tag'
    }
  }

  // Unflagged city route: MTC operates mixed Ordinary, Deluxe, Express, and E/V AC fleets on the same route number.
  return {
    inferred: 'ordinary',
    typicalFleetCategory: 'deluxe',
    isNightTime: false,
    isMixedFleet: true,
    categoryVerified: false,
    confidence: 'mixed_fleet_route'
  }
}

/**
 * Look up the official MTC fare for a given category and stage number (1..30, or 1..5 for Premium)
 */
export function lookupStageFare(category = 'ordinary', stage = 1) {
  const catObj = FARES.bus.categories[category] || FARES.bus.categories.ordinary
  const table = catObj.stageTable
  const idx = Math.max(0, Math.min(table.length - 1, Math.round(stage) - 1))
  return table[idx]
}

/**
 * Check if a bus route + boarding/alighting stop pair has a verified MTC stage count in FARES.bus.verifiedRouteStages.
 * Returns { stages, exact: true, source } if verified, or null if not found.
 */
export function lookupVerifiedBusStages(routeShort = '', fromStop = '', toStop = '') {
  const cleanRoute = String(routeShort)
    .trim()
    .toUpperCase()
    .replace(/\s+(AC|A\/C|DLX|DELUXE|EXP|EXPRESS|EV|E\/V|LSS|PINK|ULA|PRM|PREMIUM).*$/i, '')
  const baseRoute = cleanRoute.replace(/([0-9])X$/i, '$1')
  const routeTable =
    FARES.bus.verifiedRouteStages?.[cleanRoute] ||
    FARES.bus.verifiedRouteStages?.[baseRoute]
  if (!routeTable) return null

  const nf = normName(fromStop)
  const nt = normName(toStop)
  if (!nf || !nt) return null

  const entries = []
  if (routeTable.stopsToStage && typeof routeTable.stopsToStage === 'object') {
    for (const [stopKey, stg] of Object.entries(routeTable.stopsToStage)) {
      entries.push({ stop: normName(stopKey), stage: stg })
    }
  }
  if (Array.isArray(routeTable.stages)) {
    for (const entry of routeTable.stages) {
      entries.push({ stop: normName(entry.stop), stage: entry.stage })
    }
  }
  if (!entries.length) return null

  const matchStop = target => {
    for (const entry of entries) {
      if (entry.stop === target) return entry.stage
    }
    for (const entry of entries) {
      if (target.includes(entry.stop) || entry.stop.includes(target)) return entry.stage
    }
    return null
  }

  const sFrom = matchStop(nf)
  const sTo = matchStop(nt)
  if (sFrom != null && sTo != null && sFrom !== sTo) {
    const stages = Math.max(1, Math.min(30, Math.abs(sTo - sFrom)))
    return {
      stages,
      fromStageIndex: sFrom,
      toStageIndex: sTo,
      exact: true,
      source: `Verified MTC Stage Table (Route ${cleanRoute}: ${routeTable.description})`
    }
  }
  return null
}

/**
 * Convert bus route segment into MTC Fare Stages (1..30).
 * 1. First checks FARES.bus.verifiedRouteStages for an exact verified stage count.
 * 2. Otherwise estimates stage count from route distance (calibrated at ~1.6 km per stage in Chennai)
 *    and marks the result as Estimated (`exact: false`, `isEstimatedStage: true`).
 *    Never assumes 1 GTFS bus stop = 1 fare stage, and never returns a flat ₹5 minimum for multi-stage rides.
 */
export function computeBusStages({
  route = '',
  fromStop = '',
  toStop = '',
  rawDistanceKm = 0,
  stopsCount = 1,
  alreadyRoadDistance = false
}) {
  const verified = lookupVerifiedBusStages(route, fromStop, toStop)
  if (verified) {
    const effectiveKm = alreadyRoadDistance
      ? Math.max(0.5, rawDistanceKm)
      : Math.max(0.5, rawDistanceKm * (FARES.bus.circuityFactor || 1.25))
    return {
      stages: verified.stages,
      fromStageIndex: verified.fromStageIndex,
      toStageIndex: verified.toStageIndex,
      effectiveKm: Math.round(effectiveKm * 10) / 10,
      exact: true,
      isEstimatedStage: false,
      stageSource: verified.source
    }
  }

  const circuity = alreadyRoadDistance ? 1.0 : FARES.bus.circuityFactor || 1.25
  const stageLen = FARES.bus.stageLengthKm || 1.6
  const effectiveKm = Math.max(0.4, rawDistanceKm * circuity)

  const distStages = Math.ceil(effectiveKm / stageLen)
  // Typical MTC Chennai stop spacing is ~2.2-2.5 bus stops per fare stage
  const minStopStages = Math.max(1, Math.floor(stopsCount / 2.5))
  const stages = Math.max(1, Math.min(30, Math.max(distStages, minStopStages)))

  return {
    stages,
    fromStageIndex: null,
    toStageIndex: null,
    effectiveKm: Math.round(effectiveKm * 10) / 10,
    exact: false,
    isEstimatedStage: true,
    stageSource: `Estimated from ${Math.round(effectiveKm * 10) / 10} km route distance (~${stageLen} km/stage)`
  }
}

/**
 * Calculate detailed MTC Bus Fare for a single bus leg across all 11 official MTC categories:
 * - ordinary (₹5–₹24)
 * - express (₹7–₹35)
 * - deluxe (₹11–₹49)
 * - small (₹7–₹35)
 * - night (₹11–₹49)
 * - ev_deluxe (₹11–₹49)
 * - ev_ac (₹15–₹80)
 * - pink (₹5–₹24)
 * - chennai_ula_vintage (₹11–₹49, ₹50 unlimited day pass)
 * - chennai_ula_ac (₹15–₹80, ₹100 unlimited day pass)
 * - premium (Stages 1–5: ₹50–₹150)
 *
 * Also accounts for:
 * - Cess & toll policy (all-inclusive under G.O. Ms. No. 48; zero double-counting).
 * - Free-travel concessions (Vidiyal Payanam ₹0 women's free travel on Ordinary, Pink, and Small Bus only;
 *   never applied to ineligible Express, Deluxe, Night, E/V Deluxe, E/V AC, AC, Ula, or Premium services).
 * - Exact vs Estimated status and mixed-fleet fare ranges when stage count or service class is not verified.
 */
export function calculateBusLegFare({
  route = '',
  long = '',
  fromStop = '',
  toStop = '',
  stopsCount = 1,
  rawDistanceKm = 0,
  alreadyRoadDistance = false,
  depMin = null,
  preferredCategory = null,
  concession = null
}) {
  if ((!fromStop || !toStop) && (!rawDistanceKm || rawDistanceKm <= 0) && (!stopsCount || stopsCount <= 0)) {
    return {
      mode: 'bus',
      status: 'unavailable',
      exact: false,
      isEstimatedStage: false,
      fareStatus: 'Fare unavailable',
      reason: 'Missing boarding/alighting stop or route distance data.',
      route,
      fromStop: fromStop || 'Unknown',
      toStop: toStop || 'Unknown',
      stopsCount: 0,
      stages: 0,
      baseFare: null,
      additionalCharges: null,
      cessIncluded: 0,
      finalFare: null,
      effectiveFare: null
    }
  }

  const catInfo = inferBusCategory(route, long, depMin)
  const hasExplicitPreferred =
    preferredCategory &&
    preferredCategory !== 'auto' &&
    Boolean(FARES.bus.categories[preferredCategory])
  const cat = hasExplicitPreferred ? preferredCategory : catInfo.inferred
  const catObj = FARES.bus.categories[cat] || FARES.bus.categories.ordinary
  const categoryVerified = hasExplicitPreferred || catInfo.categoryVerified

  const stageInfo = computeBusStages({
    route,
    fromStop,
    toStop,
    rawDistanceKm,
    stopsCount,
    alreadyRoadDistance
  })
  const stages = stageInfo.stages
  const premiumStage = Math.min(5, Math.max(1, stages))

  const allCategoryFares = {
    ordinary: lookupStageFare('ordinary', stages),
    express: lookupStageFare('express', stages),
    deluxe: lookupStageFare('deluxe', stages),
    small: lookupStageFare('small', stages),
    night: lookupStageFare('night', stages),
    ev_deluxe: lookupStageFare('ev_deluxe', stages),
    ev_ac: lookupStageFare('ev_ac', stages),
    pink: lookupStageFare('pink', stages),
    chennai_ula_vintage: lookupStageFare('chennai_ula_vintage', stages),
    chennai_ula_ac: lookupStageFare('chennai_ula_ac', stages),
    premium: lookupStageFare('premium', premiumStage),
    // Backward-compatible aliases
    ac: lookupStageFare('ev_ac', stages),
    chennai_ula: lookupStageFare('chennai_ula_vintage', stages)
  }

  const faresByCategory = {
    ordinary: allCategoryFares.ordinary,
    express: allCategoryFares.express,
    deluxe: allCategoryFares.deluxe,
    ac: allCategoryFares.ev_ac,
    night: allCategoryFares.night
  }

  const baseOrdinaryFare = allCategoryFares.ordinary
  const selectedFare = allCategoryFares[cat] ?? baseOrdinaryFare
  const serviceSurcharge = Math.max(0, selectedFare - baseOrdinaryFare)

  // Concessions: Vidiyal Payanam women's free travel applies ONLY to Ordinary, Pink, and Small Bus services
  const eligibleForWomenFree = Boolean(catObj.womenFreeScheme)
  const eligibleForStudentPass = Boolean(catObj.studentFreePass)
  const eligibleForPwdFree = Boolean(catObj.pwdFreeScheme)

  let effectiveFare = selectedFare
  let concessionApplied = null
  let concessionRejectedReason = null
  let concessionSaved = 0

  if (concession === 'women_free') {
    if (eligibleForWomenFree) {
      effectiveFare = 0
      concessionSaved = selectedFare
      concessionApplied = 'Vidiyal Payanam (Women / Transgender Free Travel — ₹0)'
    } else {
      concessionRejectedReason = `Vidiyal Payanam free travel is valid only on Ordinary, Pink, and Small Bus services (not applicable on ${catObj.shortName}).`
    }
  } else if (concession === 'student_pass') {
    if (eligibleForStudentPass) {
      effectiveFare = 0
      concessionSaved = selectedFare
      concessionApplied = 'Government Student Free Bus Pass (₹0)'
    } else {
      concessionRejectedReason = `Student free bus pass is not applicable on ${catObj.shortName}.`
    }
  } else if (concession === 'pwd_free') {
    if (eligibleForPwdFree) {
      effectiveFare = 0
      concessionSaved = selectedFare
      concessionApplied = 'Persons with Disabilities (PwD) Free Travel Concession (₹0)'
    } else {
      concessionRejectedReason = `PwD free travel concession is not applicable on ${catObj.shortName} (75% surcharge applies on Deluxe).`
    }
  }

  // Exact only when stage count is verified AND service category is either verified from route tag or explicitly selected
  const isExact = stageInfo.exact && categoryVerified
  const fareRange = {
    min: allCategoryFares.ordinary,
    typical: allCategoryFares.deluxe,
    max: allCategoryFares.ev_ac,
    ordinary: allCategoryFares.ordinary,
    express: allCategoryFares.express,
    deluxe: allCategoryFares.deluxe,
    evAc: allCategoryFares.ev_ac,
    label: `₹${allCategoryFares.ordinary}–₹${allCategoryFares.deluxe} (AC ₹${allCategoryFares.ev_ac})`
  }

  const fareStatus = isExact
    ? 'Exact fare (Verified MTC Stage Table)'
    : stageInfo.isEstimatedStage && !categoryVerified
      ? 'Estimated fare (Stage & Fleet Range)'
      : !categoryVerified
        ? 'Estimated fare (Mixed Fleet Range)'
        : 'Estimated fare'

  return {
    mode: 'bus',
    status: isExact ? 'exact' : 'estimated',
    exact: isExact,
    isEstimatedStage: stageInfo.isEstimatedStage,
    isEstimatedCategory: !categoryVerified,
    categoryVerified,
    isMixedFleet: catInfo.isMixedFleet,
    fareStatus,
    stageSource: stageInfo.stageSource,
    fareSource: FARES.bus.source,
    sourceUrl: FARES.bus.sourceUrl || 'https://mtcbus.tn.gov.in/Home/fares',
    lastVerified: FARES.bus.lastVerified || '2026-11-13',
    effectiveDate: FARES.bus.effectiveDate || '2018-01-29',
    route,
    fromStop,
    toStop,
    stopsCount,
    distanceKm: stageInfo.effectiveKm,
    stages: cat === 'premium' ? premiumStage : stages,
    fromStageIndex: stageInfo.fromStageIndex,
    toStageIndex: stageInfo.toStageIndex,
    busCategory: cat,
    busCategoryLabel: catObj.shortName,
    busCategoryFullName: catObj.name,
    isNightService: catInfo.isNightTime,
    baseFare: baseOrdinaryFare,
    additionalCharges: serviceSurcharge,
    cessIncludedInTable: true,
    extraCessCharged: 0,
    cessNote: FARES.bus.cessAndSurchargePolicy?.explanation,
    unlimitedDayPassFare: catObj.unlimitedDayPassFare || null,
    finalFare: selectedFare,
    effectiveFare,
    concessionApplied,
    concessionRejectedReason,
    concessionSaved,
    fareRange,
    faresByCategory,
    allCategoryFares,
    concessions: {
      womenFree: eligibleForWomenFree ? 0 : null,
      studentFreePass: eligibleForStudentPass ? 0 : null,
      pwdFree: eligibleForPwdFree ? 0 : null,
      eligibleForWomenFree,
      eligibleForStudentPass,
      eligibleForPwdFree,
      schemeName: eligibleForWomenFree
        ? 'Vidiyal Payanam (₹0 for women, transgender passengers & PwD on Ordinary / Pink / Small buses)'
        : `No free concession on ${catObj.shortName} (full stage tariff applies)`
    }
  }
}

