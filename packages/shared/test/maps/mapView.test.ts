import { describe, expect, it } from 'vitest'
import { defaultMapSports, distanceKm, mapSportsChoice, mapStateParams, parseMapState, periodRange, recentArea } from '../../src/maps/mapView'
import { activitySport } from '../../src/format/format'
import type { MapState } from '../../src/maps/mapView'
import type { LatLng } from '../../src/maps/routeMap'

const LEUVEN: LatLng = [50.88, 4.7]
const HERENT: LatLng = [50.907, 4.676]
const BRUSSELS: LatLng = [50.85, 4.35]
const VOSGES: LatLng = [48.0, 7.0]

const route = (id: number, date: string, at: LatLng) => ({ id, date, coords: [at, [at[0] + 0.01, at[1]] as LatLng, at] })

describe('map opening view', () => {
  it('measures distances on the globe', () => {
    expect(distanceKm(LEUVEN, BRUSSELS)).toBeCloseTo(24.9, 0)
    expect(distanceKm(LEUVEN, LEUVEN)).toBe(0)
  })

  it('opens on the routes near the latest one', () => {
    const routes = [
      route(1, '2026-09-22T09:00:00', VOSGES),
      route(2, '2026-10-01T09:00:00', LEUVEN),
      route(3, '2026-10-16T09:00:00', HERENT),
      route(4, '2026-08-01T09:00:00', [50.5, 5.5]),
    ]
    const area = recentArea(routes)
    expect(area).toHaveLength(6)
    expect(area).toContainEqual(LEUVEN)
    expect(area).toContainEqual(HERENT)
    expect(area).not.toContainEqual(VOSGES)
  })

  it('follows a trip while it is the latest activity', () => {
    const area = recentArea([route(1, '2026-10-01T09:00:00', LEUVEN), route(2, '2026-10-02T09:00:00', VOSGES)])
    expect(area).toEqual(route(2, '', VOSGES).coords)
  })

  it('breaks a tie on date by the newest id and skips routes without points', () => {
    const area = recentArea([
      route(1, '2026-10-01T09:00:00', LEUVEN),
      route(2, '2026-10-01T09:00:00', VOSGES),
      { id: 3, date: '2026-12-01T09:00:00', coords: [] },
    ])
    expect(area).toEqual(route(2, '', VOSGES).coords)
    expect(recentArea([])).toEqual([])
  })
})

describe('virtual cycling on the map', () => {
  const available = ['running', 'cycling', 'virtual_cycling']

  it('is a kind of its own', () => {
    expect(activitySport({ sport: 'cycling', is_virtual: true })).toBe('virtual_cycling')
    expect(activitySport({ sport: 'cycling', is_virtual: null })).toBe('cycling')
    expect(activitySport({ sport: 'running', is_virtual: true })).toBe('running')
  })

  it('is off until you turn it on', () => {
    expect(defaultMapSports(available)).toEqual(['running', 'cycling'])
    expect(mapSportsChoice(['running', 'cycling'], available)).toBeNull()
    expect(mapSportsChoice(available, available)).toEqual(available)
    expect(mapSportsChoice(['virtual_cycling', 'cycling'], available)).toEqual(['virtual_cycling', 'cycling'])
    expect(parseMapState(new URLSearchParams('sports=cycling,virtual_cycling')).sports).toEqual(['cycling', 'virtual_cycling'])
  })

  it('leaves "no sports" apart from the default when every ride is virtual', () => {
    expect(mapSportsChoice(['virtual_cycling'], ['virtual_cycling'])).toEqual(['virtual_cycling'])
  })
})

describe('map filters in the page address', () => {
  const today = new Date(2026, 11, 4) // 4 December 2026
  const range = (period: MapState['period'], since = '', until = '') => periodRange({ period, since, until }, today)

  it('turns a period into the days it covers', () => {
    expect(range('all')).toEqual({})
    expect(range('30d')).toEqual({ since: '2026-11-05' })
    expect(range('12m')).toEqual({ since: '2025-12-05' })
    expect(range('ytd')).toEqual({ since: '2026-01-01' })
    expect(range('last-year')).toEqual({ since: '2025-01-01', until: '2025-12-31' })
    expect(range('custom', '2024-03-01', '')).toEqual({ since: '2024-03-01', until: undefined })
    expect(range('custom', 'soon', '2024-04-01')).toEqual({ since: undefined, until: '2024-04-01' })
  })

  it('crosses month and year ends', () => {
    expect(periodRange({ period: '30d', since: '', until: '' }, new Date(2026, 0, 10))).toEqual({ since: '2025-12-12' })
    expect(periodRange({ period: '12m', since: '', until: '' }, new Date(2024, 1, 29))).toEqual({ since: '2023-03-02' })
  })

  it('reads the defaults from an empty address', () => {
    expect(parseMapState(new URLSearchParams())).toEqual({ sports: null, period: 'all', since: '', until: '', mode: 'lines', at: null })
    expect(mapStateParams(parseMapState(new URLSearchParams())).toString()).toBe('')
  })

  it('round-trips every setting', () => {
    const state: MapState = {
      sports: ['running', 'cycling'],
      period: 'custom',
      since: '2025-01-01',
      until: '2025-06-30',
      mode: 'heat',
      at: [50.88, 4.7, 12],
    }
    const params = mapStateParams(state)
    expect(params.get('sports')).toBe('running,cycling')
    expect(params.get('at')).toBe('50.88000,4.70000,12')
    expect(parseMapState(params)).toEqual(state)
  })

  it('keeps "no sports" apart from "every sport"', () => {
    const none = parseMapState(new URLSearchParams('sports='))
    expect(none.sports).toEqual([])
    expect(mapStateParams(none).toString()).toBe('sports=')
  })

  it('ignores what it does not understand', () => {
    const state = parseMapState(new URLSearchParams('sports=running,curling&period=forever&since=2025-01-01&mode=x&at=1,2'))
    expect(state).toEqual({ sports: ['running'], period: 'all', since: '', until: '', mode: 'lines', at: null })
    expect(parseMapState(new URLSearchParams('at=95,4,10')).at).toBeNull()
    expect(parseMapState(new URLSearchParams('at=50,4,40')).at).toEqual([50, 4, 19])
  })
})
