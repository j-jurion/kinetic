import { describe, expect, it } from 'vitest'
import {
  CALC_SPORTS,
  calcExample,
  calcFieldError,
  calcFromParams,
  calcSamePace,
  calcSolveFor,
  calcSplits,
  calcStats,
  calcToParams,
  calculate,
} from '../../src/training/paceCalculator'
import type { CalcForm } from '../../src/training/paceCalculator'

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
