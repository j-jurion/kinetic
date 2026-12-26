import { describe, expect, it } from 'vitest'
import {
  CALC_SPORTS,
  calcEquivalents,
  calcExample,
  calcFieldError,
  calcFrom,
  calcFromParams,
  calcGoalDraft,
  calcOtherDistances,
  calcSamePace,
  calcSolveFor,
  calcSourceKey,
  calcSources,
  calcSplits,
  calcStats,
  calcToParams,
  calcTrainingPaces,
  calcVdot,
  calculate,
} from '../../src/training/paceCalculator'
import type { CalcForm } from '../../src/training/paceCalculator'
import type { Goal } from '../../src/core/types'
import { bestEffort } from '../factories'

const run = (form: Partial<CalcForm>): CalcForm => ({ ...calcExample(), ...form })
const race = run({ time: '50:25', distance: '12' })
const stats = (form: CalcForm) => Object.fromEntries(calcStats(calculate(form)!, form.solve))

describe('calculate', () => {
  it('gives the pace of 12 km in 50:25', () => {
    expect(calcStats(calculate(race)!, 'pace')).toEqual([
      ['Pace', '4:12 /km'],
      ['Time', '50:25'],
      ['Distance', '12 km'],
      ['Speed', '14.28 km/h'],
      ['Pace per mile', '6:46 /mi'],
    ])
  })

  it('gives the time from a distance and pace, and the distance from a time and pace', () => {
    expect(stats(run({ solve: 'time', distance: '21,0975', pace: '5:00' })).Time).toBe('1:45:29')
    expect(stats(run({ solve: 'distance', time: '1:00:00', pace: '4:30' })).Distance).toBe('13.333 km')
  })

  it('uses metres and /100m for swimming, and km/h for cycling', () => {
    expect(stats(calcExample('swimming')).Pace).toBe('2:00 /100m')
    const ride = { ...calcExample('cycling', 'time'), distance: '90', pace: '36' }
    expect(stats(ride)).toEqual({ Time: '2:30:00', Speed: '36.00 km/h', Distance: '90 km', Pace: '1:40 /km' })
  })

  it('rounds a pace up to the next minute instead of showing 60 seconds', () => {
    expect(stats(run({ time: '59:56', distance: '10' })).Pace).toBe('6:00 /km')
  })

  it('has no result while a used field is empty or wrong, whatever the calculated one holds', () => {
    expect(calculate(run({ time: '' }))).toBeNull()
    expect(calculate(run({ time: '0:00' }))).toBeNull()
    expect(calculate(run({ distance: '0' }))).toBeNull()
    expect(calculate(run({ pace: 'x' }))).not.toBeNull()
  })

  it.each(CALC_SPORTS)('has an example for %s that adds up', (sport) => {
    const { time, distance, pace } = calcExample(sport)
    const form = calcExample(sport, 'pace')
    expect(calcSolveFor({ ...form, pace: '' }, 'time').pace).toBe(pace)
    expect(calcSolveFor({ ...form, solve: 'time', time: '' }, 'pace').time).toBe(time)
    expect(calcSolveFor({ ...form, solve: 'distance', distance: '' }, 'pace').distance).toBe(distance)
  })
})

describe('calcFieldError', () => {
  it('explains a wrong field, but not an empty one', () => {
    expect(calcFieldError(run({ time: '' }), 'time')).toBeNull()
    expect(calcFieldError(run({ time: '50' }), 'time')).toMatch(/M:SS/)
    expect(calcFieldError(run({ pace: '0:00' }), 'pace')).toBe('Enter a pace above 0')
    expect(calcFieldError(run({ distance: '-1' }), 'distance')).toBe('Enter a distance above 0')
    expect(calcFieldError(run({ distance: '1001' }), 'distance')).toBe('Use at most 1000 km')
    expect(calcFieldError({ ...calcExample('cycling'), pace: '0' }, 'pace')).toBe('Enter a speed above 0')
  })
})

describe('calcSolveFor', () => {
  it('fills in the result, so calculating another field keeps the numbers', () => {
    const next = calcSolveFor(race, 'time')
    expect(next.pace).toBe('4:12.08')
    expect(stats(next).Time).toBe('50:25')
  })

  it('keeps what was typed when there is no result', () => {
    expect(calcSolveFor(run({ time: 'x', pace: '5:00' }), 'time')).toMatchObject({ solve: 'time', time: 'x', pace: '5:00' })
  })
})

describe('calcSamePace', () => {
  it('gives the times over the common distances', () => {
    const times = Object.fromEntries(calcSamePace(calculate(race)!).map((r) => [r.label, r.time]))
    expect(times).toMatchObject({ '5 km': '21:00', '10 km': '42:01', 'Half marathon': '1:28:38', Marathon: '2:57:17' })
  })
})

describe('calcSplits', () => {
  it('ends at the total time, with a last split at the same pace', () => {
    const rows = calcSplits(calculate(run({ time: '1:45:29', distance: '21.0975' }))!, 'even')
    expect(rows).toHaveLength(22)
    expect(rows[0]).toMatchObject({ label: '1 km', split: '5:00', pace: '5:00 /km', total: '5:00' })
    expect(rows[21]).toMatchObject({ label: '21.1 km', split: '0:29', pace: '5:00 /km', total: '1:45:29' })
  })

  it('speeds up in a negative split', () => {
    const rows = calcSplits(calculate(run({}))!, 'negative')
    expect(rows[0].pace).toBe('5:05 /km')
    expect(rows[9]).toMatchObject({ pace: '4:55 /km', total: '50:00' })
  })

  it('shows speed per 5 km for cycling', () => {
    const rows = calcSplits(calculate(calcExample('cycling'))!, 'even')
    expect(rows).toHaveLength(8)
    expect(rows[0]).toMatchObject({ label: '5 km', split: '10:00', pace: '30.0 km/h' })
  })

  it('lists none for an absurd calculated distance', () => {
    expect(calcSplits(calculate(run({ solve: 'distance', time: '9999:00:00', pace: '0:01' }))!, 'even')).toEqual([])
  })
})

describe('URL parameters', () => {
  const read = (params: Record<string, string>) => calcFromParams((key) => params[key] ?? null)

  it('hold what was filled in', () => {
    expect(calcToParams(race)).toEqual({ sport: 'running', solve: 'pace', time: '50:25', distance: '12' })
    expect(read(calcToParams(race))).toMatchObject({ solve: 'pace', time: '50:25', distance: '12' })
  })

  it('keep a cleared field empty and ignore unknown values', () => {
    expect(read({ time: '' }).time).toBe('')
    expect(read({ sport: 'chess', solve: 'luck' })).toEqual(calcExample())
  })
})

describe('as a race', () => {
  const equivalents = (form: CalcForm) => Object.fromEntries(calcEquivalents(calculate(form)!).map((r) => [r.label, r.time]))

  it('matches the published VDOT tables: 50 is 19:57, 41:21, 1:31:35 and 3:10:49', () => {
    const seconds = (text: string) => text.split(':').reduce((s, p) => s * 60 + Number(p), 0)
    const times = equivalents(run({ time: '19:57', distance: '5' }))
    expect(times['5 km']).toBe('19:57')
    expect(Math.abs(seconds(times['10 km']) - 2481)).toBeLessThan(5)
    expect(Math.abs(seconds(times['Half marathon']) - 5495)).toBeLessThan(10)
    expect(Math.abs(seconds(times.Marathon) - 11449)).toBeLessThan(20)
  })

  it('slows down with the distance, unlike the same pace', () => {
    const paces = calcEquivalents(calculate(race)!).map((r) => r.pace)
    expect([...paces].sort()).toEqual(paces)
    expect(new Set(paces).size).toBe(paces.length)
  })

  it('is shown over other distances where it applies, else the same pace', () => {
    const half = (form: CalcForm) => {
      const { note, rows } = calcOtherDistances(calculate(form)!)
      return [note.split(' ').slice(0, 3).join(' '), rows.find((r) => r.label === 'Half marathon')?.time]
    }
    expect(half(run({ time: '42:00', distance: '10' }))).toEqual(['What you could', '1:33:02'])
    expect(half(run({ time: '4:12', distance: '1' }))).toEqual(['Your time if', '1:28:37'])
    expect(calcOtherDistances(calculate(calcExample('cycling'))!)).toMatchObject({ note: 'Your time if you keep the same speed.', rows: [{ time: '40:00' }, {}, {}, {}, {}, {}] })
  })

  it('gives training paces from recovery to intervals', () => {
    const paces = calcTrainingPaces(calculate(race)!)
    expect(paces.map((p) => p.label)).toEqual(['Recovery', 'Easy', 'Threshold', 'Intervals'])
    expect(paces.every((p) => /^\d:\d\d–\d:\d\d \/km$/.test(p.pace))).toBe(true)
    expect([...paces].map((p) => p.pace).sort().reverse()).toEqual(paces.map((p) => p.pace))
  })

  it('says nothing about other sports, sprints, ultras and impossible paces', () => {
    for (const form of [
      calcExample('cycling'),
      calcExample('swimming'),
      run({ time: '1:00', distance: '0.4' }),
      run({ time: '9:00:00', distance: '100' }),
      run({ time: '9:00:00', distance: '10' }),
      run({ time: '10:00', distance: '10' }),
    ]) {
      expect(calcVdot(calculate(form)!)).toBeNull()
      expect(calcEquivalents(calculate(form)!)).toEqual([])
      expect(calcTrainingPaces(calculate(form)!)).toEqual([])
    }
  })
})

describe('your own data', () => {
  const goal = (fields: Partial<Goal>) =>
    ({ id: 1, name: 'Rotterdam', sport: 'running', status: 'upcoming', distance_meters: 42195, target_seconds: 11700, date: '2027-04-11', ...fields }) as Goal
  const efforts = [
    bestEffort({ sport: 'running', distance_meters: 5000, duration_seconds: 1205.4, date: '2026-05-01T09:00:00' }),
    bestEffort({ sport: 'running', distance_meters: 5000, duration_seconds: 1300, date: '2026-06-01T09:00:00' }),
  ]

  it('offers upcoming goals with a target, soonest first, then the best per distance', () => {
    const goals = [
      goal({}),
      goal({ id: 2, name: 'Trail', sport: 'trail_running', date: '2027-02-01' }),
      goal({ id: 3, status: 'achieved' }),
      goal({ id: 4, target_seconds: null }),
      goal({ id: 5, sport: 'cycling' }),
    ]
    expect(calcSources(efforts, goals, 'running').map((s) => s.label)).toEqual([
      'Goal: Trail · 3:15:00',
      'Goal: Rotterdam · 3:15:00',
      'Best 5 km · 20:05 · 01-05-2026',
    ])
    expect(calcSources([], goals, 'cycling').map((s) => s.key)).toEqual(['goal-5'])
  })

  it('fills in the form, and knows its source until it changes', () => {
    const sources = calcSources(efforts, [goal({})], 'running')
    const form = calcFrom(calcExample('running', 'time'), sources[1])
    expect(form).toMatchObject({ solve: 'pace', time: '20:05.4', distance: '5' })
    expect(calcSourceKey(form, sources)).toBe('best-5000')
    expect(calcSourceKey({ ...form, time: '20:00' }, sources)).toBe('')
  })

  it('starts a goal from the result, in whole seconds', () => {
    expect(calcGoalDraft(calculate(run({ solve: 'time', distance: '21.0975', pace: '5:00' }))!)).toEqual({
      sport: 'running',
      distance: '21.0975',
      target: '1:45:29',
    })
  })
})
