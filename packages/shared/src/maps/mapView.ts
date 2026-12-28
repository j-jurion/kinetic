// The all-activities map: where it opens, and its filters kept in the page address. Shared by
// the web and mobile maps.
import { SPORTS, VIRTUAL_CYCLING } from '../format/format'
import type { LatLng } from './routeMap'

/** Routes this far from the latest one are left out of the opening view. */
export const RECENT_AREA_KM = 25
/** The opening view never zooms in closer than this, even for one short route. */
export const RECENT_AREA_MAX_ZOOM = 13

interface Located {
  id: number
  date: string
  coords: LatLng[]
}

/** Great-circle distance in km. */
export function distanceKm(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180
  const dLat = (b[0] - a[0]) * rad
  const dLng = (b[1] - a[1]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)))
}

function middle(coords: LatLng[]): LatLng {
  return coords[Math.floor(coords.length / 2)]
}

/**
 * The points the map opens on: every route within `km` of the most recent one, so it shows the
 * area you are active in now (home, or the place you are travelling) instead of every country
 * you ever recorded a route in. Empty when there are no routes.
 */
export function recentArea<T extends Located>(routes: T[], km = RECENT_AREA_KM): LatLng[] {
  const located = routes.filter((r) => r.coords.length > 0)
  if (!located.length) return []
  const latest = located.reduce((a, b) => (b.date > a.date || (b.date === a.date && b.id > a.id) ? b : a))
  const centre = middle(latest.coords)
  return located.filter((r) => distanceKm(centre, middle(r.coords)) <= km).flatMap((r) => r.coords)
}

// ── Sports on the map ───────────────────────────────────────────────────────

const MAP_SPORTS = SPORTS.flatMap((sport) => (sport === 'cycling' ? [sport, VIRTUAL_CYCLING] : [sport]))

/** The sports drawn until you choose: all but virtual cycling, whose routes are in made-up places. */
export function defaultMapSports(available: string[]): string[] {
  return available.filter((sport) => sport !== VIRTUAL_CYCLING)
}

/** A selection as kept in the map's state: null when it is the default one. */
export function mapSportsChoice(selected: string[], available: string[]): string[] | null {
  const usual = defaultMapSports(available)
  return selected.length === usual.length && usual.every((sport) => selected.includes(sport)) ? null : selected
}

// ── Filters and view, kept in the page address ──────────────────────────────

/** Which activities the map draws, by date. */
export type MapPeriod = 'all' | '30d' | '12m' | 'ytd' | 'last-year' | 'custom'
export const MAP_PERIODS: [MapPeriod, string][] = [
  ['all', 'All time'],
  ['30d', 'Last 30 days'],
  ['12m', 'Last 12 months'],
  ['ytd', 'This year'],
  ['last-year', 'Last year'],
  ['custom', 'Custom…'],
]

/** Lines: each route in its sport's colour. Heat: how often a road was used. */
export type MapMode = 'lines' | 'heat'

export interface MapState {
  /** The sports drawn; null for the default ones (defaultMapSports). */
  sports: string[] | null
  period: MapPeriod
  /** Days (YYYY-MM-DD) of a custom period, both included; either may be empty. */
  since: string
  until: string
  mode: MapMode
  /** Where the map was left: latitude, longitude, zoom. Null opens on the latest activity. */
  at: [number, number, number] | null
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** A day as YYYY-MM-DD in local time. */
export function isoDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** The days a period covers, as the since and until of the /map request. */
export function periodRange(state: Pick<MapState, 'period' | 'since' | 'until'>, today = new Date()): { since?: string; until?: string } {
  const year = today.getFullYear()
  const back = (days: number, months = 0) => isoDay(new Date(year, today.getMonth() - months, today.getDate() - days))
  switch (state.period) {
    case '30d':
      return { since: back(29) }
    case '12m':
      return { since: back(-1, 12) }
    case 'ytd':
      return { since: `${year}-01-01` }
    case 'last-year':
      return { since: `${year - 1}-01-01`, until: `${year - 1}-12-31` }
    case 'custom':
      return { since: DAY.test(state.since) ? state.since : undefined, until: DAY.test(state.until) ? state.until : undefined }
    default:
      return {}
  }
}

/** The map's filters and view as read from the page address. */
export function parseMapState(params: URLSearchParams): MapState {
  const sportsParam = params.get('sports')
  const period = MAP_PERIODS.find(([key]) => key === params.get('period'))?.[0] ?? 'all'
  const at = (params.get('at') ?? '').split(',').map(Number)
  return {
    sports: sportsParam === null ? null : sportsParam.split(',').filter((s) => MAP_SPORTS.includes(s)),
    period,
    since: period === 'custom' && DAY.test(params.get('since') ?? '') ? params.get('since')! : '',
    until: period === 'custom' && DAY.test(params.get('until') ?? '') ? params.get('until')! : '',
    mode: params.get('mode') === 'heat' ? 'heat' : 'lines',
    at:
      at.length === 3 && at.every(Number.isFinite) && Math.abs(at[0]) <= 90 && Math.abs(at[1]) <= 180
        ? [at[0], at[1], Math.round(Math.min(19, Math.max(1, at[2])))]
        : null,
  }
}

/** The page address parameters for a map state; defaults are left out. */
export function mapStateParams(state: MapState): URLSearchParams {
  const params = new URLSearchParams()
  if (state.sports) params.set('sports', state.sports.join(','))
  if (state.period !== 'all') params.set('period', state.period)
  if (state.period === 'custom') {
    if (state.since) params.set('since', state.since)
    if (state.until) params.set('until', state.until)
  }
  if (state.mode !== 'lines') params.set('mode', state.mode)
  if (state.at) params.set('at', `${state.at[0].toFixed(5)},${state.at[1].toFixed(5)},${state.at[2]}`)
  return params
}
