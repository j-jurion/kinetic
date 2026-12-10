import { describe, expect, it } from 'vitest'
import {
  availableSports,
  eventsPerYear,
  isSportKey,
  legDisciplines,
  legHeartRates,
  legPerformance,
  multisportEvents,
  paceValues,
  rideValues,
  sportSummary,
  summaryStats,
  swimValues,
  weeklyVolume,
} from '../../src/format/sports'
import { isRun } from '../../src/training/training'
import { at, trainingActivity as ta } from '../factories'

describe('weekly volume', () => {
  it('adds up distance, time, climbing and the longest session per week, with empty weeks', () => {
    const weeks = weeklyVolume(
      [
        ta({ date: '2026-01-05T08:00:00', distance_meters: 10000, moving_seconds: 3000, elevation_gain_meters: 50 }),
        ta({ date: '2026-01-07T08:00:00', distance_meters: 15000, moving_seconds: 4500 }),
        ta({ date: '2026-01-08T08:00:00', sport: 'cycling', distance_meters: 40000 }), // not a run
        ta({ date: '2026-01-20T08:00:00', distance_meters: 5000, moving_seconds: 1500 }),
      ],
      isRun,
      null,
      at(2026, 1, 21),
    )
    expect(weeks.map((w) => w.value.distance)).toEqual([25000, 0, 5000])
    expect(weeks[0].value).toEqual({ distance: 25000, seconds: 7500, elevation: 50, count: 2, longest: 15000 })
    expect(weeks[1].value.count).toBe(0)
  })

  it('is empty without matching activities', () => {
    expect(weeklyVolume([ta({ sport: 'cycling' })], isRun, null, at(2026, 1, 21))).toEqual([])
  })
})

describe('per-activity trends', () => {
  it('gives the pace per km for runs and per 100 m for swims, skipping short ones', () => {
    const run = ta({ distance_meters: 10000, moving_seconds: 3000 })
    const short = ta({ distance_meters: 1000, moving_seconds: 200 })
    expect(paceValues([run, short], isRun, 1000).map((p) => p.value)).toEqual([300])
    const swim = ta({ sport: 'swimming', distance_meters: 2000, moving_seconds: 2400 })
    expect(swimValues([swim, run], 'pace').map((p) => p.value)).toEqual([120])
  })

  it('reads SWOLF and stroke rate of swims only', () => {
    const swim = ta({ sport: 'swimming', avg_swolf: 38, avg_stroke_rate: 30 })
    expect(swimValues([swim, ta({ avg_swolf: 50 })], 'swolf').map((p) => p.value)).toEqual([38])
    expect(swimValues([swim], 'stroke_rate').map((p) => p.value)).toEqual([30])
  })

  it('gives ride speed, power, efficiency factor and cadence', () => {
    const ride = ta({
      sport: 'cycling',
      distance_meters: 30000,
      moving_seconds: 3600,
      avg_power: 180,
      normalized_power: 200,
      avg_heart_rate: 140,
      avg_cadence: 88,
    })
    const short = ta({ sport: 'cycling', moving_seconds: 300, avg_power: 300 })
    const noPower = ta({ sport: 'cycling', distance_meters: 20000, moving_seconds: 3600, avg_heart_rate: 130 })
    expect(rideValues([ride, short, noPower], 'speed').map((p) => Math.round(p.value * 10) / 10)).toEqual([30, 20])
    expect(rideValues([ride, short, noPower], 'power').map((p) => p.value)).toEqual([180])
    // Normalized power is preferred over average power
    expect(rideValues([ride], 'efficiency')[0].value).toBeCloseTo(200 / 140)
    // Pedalling cadence is not doubled like running steps
    expect(rideValues([ride], 'cadence')[0].value).toBe(88)
  })
})

describe('multisport events', () => {
  const triathlon = ta({ id: 100, sport: 'triathlon', date: '2025-06-01T09:00:00', duration_seconds: 4000 })
  const swim = ta({ parent_id: 100, sport: 'swimming', date: '2025-06-01T09:00:00', duration_seconds: 900 })
  const run = ta({ parent_id: 100, sport: 'running', date: '2025-06-01T10:00:00', duration_seconds: 1200 })
  const ride = ta({ parent_id: 100, sport: 'cycling', date: '2025-06-01T09:17:00', duration_seconds: 1800 })
  const duathlon = ta({ id: 200, sport: 'duathlon', date: '2026-04-01T09:00:00', duration_seconds: 1000 })

  it('orders the legs, sums them per discipline and counts the rest as transitions', () => {
    const [event] = multisportEvents([run, triathlon, ride, swim, ta({ sport: 'running' })])
    expect(event.event.id).toBe(100)
    expect(event.legs.map((l) => l.discipline)).toEqual(['Swim', 'Bike', 'Run'])
    expect(event.byDiscipline).toEqual({ Swim: 900, Bike: 1800, Run: 1200, Other: 0 })
    expect(event.transitionSeconds).toBe(100)
    expect(event.totalSeconds).toBe(4000)
  })

  it('never has negative transitions when the legs add up to more than the event', () => {
    const short = ta({ id: 300, sport: 'multisport', duration_seconds: 500 })
    const [event] = multisportEvents([short, ta({ parent_id: 300, duration_seconds: 600 })])
    expect(event.transitionSeconds).toBe(0)
    expect(event.totalSeconds).toBe(600)
  })

  it('gives swim and run leg paces and bike leg speeds', () => {
    const legs = [
      ta({ parent_id: 500, sport: 'swimming', date: '2026-06-01T09:00:00', avg_speed_ms: 1 }),
      ta({ parent_id: 500, sport: 'cycling', date: '2026-06-01T09:30:00', avg_speed_ms: 10 }),
      ta({ parent_id: 500, sport: 'running', date: '2026-06-01T11:00:00', avg_speed_ms: 4 }),
    ]
    const events = multisportEvents([ta({ id: 500, sport: 'triathlon', date: '2026-06-01T09:00:00' }), ...legs])
    expect(legPerformance(events, 'Swim').map((p) => p.value)).toEqual([100])
    expect(legPerformance(events, 'Bike')[0].value).toBeCloseTo(36)
    expect(legPerformance(events, 'Run').map((p) => p.value)).toEqual([250])
    expect(legDisciplines(events)).toEqual(['Swim', 'Bike', 'Run'])
  })

  it('weights the heart rate of repeated legs by their time and skips events without it', () => {
    const duo = ta({ id: 600, sport: 'duathlon', date: '2026-05-01T09:00:00' })
    const legs = [
      ta({ parent_id: 600, sport: 'running', date: '2026-05-01T09:00:00', duration_seconds: 1000, avg_heart_rate: 160 }),
      ta({ parent_id: 600, sport: 'cycling', date: '2026-05-01T09:20:00', duration_seconds: 3000, avg_heart_rate: 150 }),
      ta({ parent_id: 600, sport: 'running', date: '2026-05-01T10:15:00', duration_seconds: 3000, avg_heart_rate: 170 }),
    ]
    const noHeartRate = ta({ id: 700, sport: 'triathlon', date: '2026-06-01T09:00:00' })
    const rows = legHeartRates(multisportEvents([duo, ...legs, noHeartRate, ta({ parent_id: 700, sport: 'running', avg_heart_rate: null })]))
    expect(rows).toHaveLength(1)
    expect(rows[0].heartRate).toEqual({ Bike: 150, Run: 167.5 })
  })

  it('counts events per year and sport', () => {
    const perYear = eventsPerYear(multisportEvents([triathlon, duathlon, ta({ id: 400, sport: 'triathlon', date: '2026-07-01T09:00:00' })]))
    expect(perYear.years).toEqual([2025, 2026])
    expect(perYear.counts).toEqual({ triathlon: [1, 1], duathlon: [0, 1] })
  })

  it('counts only the events in the range for the multisport tab', () => {
    const summary = sportSummary([triathlon, swim, ride, run, duathlon], 'multisport', at(2026, 2, 1))
    expect(summary).toEqual({ count: 1, distance: 10000, seconds: 1000 })
  })
})

describe('sport tabs', () => {
  it('shows only the sports with activities, or all four without any', () => {
    expect(availableSports([ta({ sport: 'running' }), ta({ sport: 'swimming' })])).toEqual(['running', 'swimming'])
    expect(availableSports([])).toEqual(['multisport', 'running', 'cycling', 'swimming'])
    // The legs of a triathlon count for their own sports too
    const tri = ta({ id: 600, sport: 'triathlon' })
    expect(availableSports([tri, ta({ parent_id: 600, sport: 'cycling' })])).toEqual(['multisport', 'cycling'])
  })

  it('sums the sessions in the range, multisport legs included', () => {
    const tri = ta({ id: 500, sport: 'triathlon', date: '2026-04-01T09:00:00', duration_seconds: 7000, distance_meters: 51500 })
    const activities = [
      ta({ sport: 'running', date: '2026-04-10T08:00:00', distance_meters: 10000, moving_seconds: 3000 }),
      ta({ sport: 'trail_running', date: '2026-04-11T08:00:00', distance_meters: 15000, moving_seconds: 6000 }),
      ta({ sport: 'running', date: '2025-01-01T08:00:00', distance_meters: 42195 }), // before the range
      tri,
      ta({ parent_id: 500, sport: 'running', date: '2026-04-01T10:00:00', distance_meters: 10000, moving_seconds: 2700 }),
    ]
    const from = at(2026, 2, 1)
    expect(sportSummary(activities, 'running', from)).toEqual({ count: 3, distance: 35000, seconds: 11700 })
    expect(sportSummary(activities, 'multisport', from)).toEqual({ count: 1, distance: 51500, seconds: 7000 })
    expect(sportSummary(activities, 'running', null).count).toBe(4)
    expect(summaryStats('running', sportSummary(activities, 'running', from))).toEqual([
      ['Sessions', '3'],
      ['Distance', '35 km'],
      ['Moving time', '3h 15m'],
    ])
  })

  it('recognises the sport keys used in the route', () => {
    expect(isSportKey('cycling')).toBe(true)
    expect(isSportKey('hiking')).toBe(false)
    expect(isSportKey(undefined)).toBe(false)
  })
})
