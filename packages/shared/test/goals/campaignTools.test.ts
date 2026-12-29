import { describe, expect, it } from 'vitest'
import {
  alignedWeeks,
  campaignPhases,
  campaignTotals,
  canPredict,
  currentOffset,
  goalsCalendar,
  halves,
  phaseOn,
  phaseProgress,
  predictFrom,
  predictionText,
  predictionTrend,
  predictToday,
  splitTable,
  taperWeeks,
  tuneUpGoal,
  tuneUpRaces,
  predictionSummary,
  raceSeconds,
  volumeExponent,
  volumeText,
  weeklyRunning,
} from '../../src/goals/campaignTools'
import { campaignWeeks } from '../../src/goals/goals'
import type { BestEffortRow, CampaignActivity, Goal } from '../../src/core/types'
import { at } from '../factories'

const MARATHON = 42195

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1, kind: 'race', name: 'Rotterdam Marathon', sport: 'running', distance_meters: MARATHON,
    target_seconds: 3 * 3600 + 15 * 60, date: '2026-04-12', location: 'Rotterdam', priority: 'A', notes: null,
    campaign_id: null, campaign_name: null, activity_id: null, marked_race: false, created_at: '2026-01-01T00:00:00',
    status: 'upcoming', record: null, target_amount: null, result_amount: null, result_seconds: null, result_activity_id: null, result_date: null, ...fields,
  }
}

function effort(distance: number, seconds: number, date: string, name = 'Run'): BestEffortRow {
  return {
    id: Math.round(distance + seconds), activity_id: 1, sport: 'running', distance_meters: distance, duration_seconds: seconds,
    date, year: Number(date.slice(0, 4)), activity_name: name, kind: 'training', is_race: false, elevation_gain_meters: null, parent_sport: null,
  } as BestEffortRow
}

function activity(fields: Partial<CampaignActivity>): CampaignActivity {
  return { id: 1, name: 'Run', sport: 'running', kind: 'training', date: '2026-02-01T08:00:00', distance_meters: 10000, duration_seconds: 3000, excluded: false, ...fields } as CampaignActivity
}

describe('phases', () => {
  const campaign = { start_date: '2025-12-22', end_date: '2026-04-12' } // 16 weeks
  it('tapers by how long the race takes: over 2½ hours 3 weeks, over 75 minutes 2, else 1', () => {
    expect([taperWeeks(4 * 3600), taperWeeks(2.5 * 3600 + 1), taperWeeks(2.5 * 3600), taperWeeks(75 * 60 + 1), taperWeeks(75 * 60), taperWeeks(null)]).toEqual([
      3, 3, 2, 2, 1, 2,
    ])
    const weeks = (fields: Partial<Goal>) => taperWeeks(raceSeconds(goal(fields)))
    // Running: the target time when there is one, else the distance at 6:00 /km
    expect(weeks({})).toBe(3)
    expect(weeks({ target_seconds: null })).toBe(3)
    expect(weeks({ distance_meters: 21097.5, target_seconds: null })).toBe(2)
    expect(weeks({ distance_meters: 21097.5, target_seconds: 70 * 60 })).toBe(1)
    expect(weeks({ distance_meters: 10000, target_seconds: null })).toBe(1)
    // Swimming at 2:00 /100 m without a target
    expect(weeks({ sport: 'swimming', distance_meters: 1500, target_seconds: null })).toBe(1)
    expect(weeks({ sport: 'swimming', distance_meters: 3800, target_seconds: null })).toBe(2)
    expect(weeks({ sport: 'swimming', distance_meters: 10000, target_seconds: null })).toBe(3)
    // An Olympic triathlon at 18 km/h, and a goal without distance or target
    expect(weeks({ sport: 'triathlon', distance_meters: 51500, target_seconds: null })).toBe(3)
    expect(raceSeconds(goal({ sport: 'strength', distance_meters: null, target_seconds: null }))).toBeNull()
    expect(raceSeconds(null)).toBeNull()
  })
  it('counts back from race day: the taper, three peak weeks, then build and base', () => {
    const phases = campaignPhases(campaign, goal())
    expect(phases.map((p) => [p.name, p.firstWeek, p.lastWeek])).toEqual([
      ['Base', 1, 5],
      ['Build', 6, 10],
      ['Peak', 11, 13],
      ['Taper', 14, 16],
    ])
    expect(phases[3].end).toEqual(at(2026, 4, 13))
    expect(phaseOn(phases, at(2026, 3, 30, 12))?.name).toBe('Taper')
    expect(phaseOn(phases, at(2026, 5, 1))).toBeNull()
    expect(phases.map((p) => phaseProgress(p, at(2026, 3, 30, 12)))).toEqual([1, 1, 1, expect.closeTo(1 / 3 + 0.5 / 21, 2)])
    expect(phaseProgress(phases[0], at(2025, 12, 1))).toBe(0)
  })
  it('keeps the taper in a short campaign', () => {
    const phases = campaignPhases({ start_date: '2026-03-23', end_date: '2026-04-12' }, goal())
    expect(phases.map((p) => p.name)).toEqual(['Taper'])
  })
})

describe('pace band', () => {
  it('splits evenly, with a short last split', () => {
    const rows = splitTable(goal({ target_seconds: 42195 * 0.3 }), 'even') // 5:00 /km
    expect(rows).toHaveLength(43)
    expect(rows[0]).toMatchObject({ label: '1 km', pace: '5:00 /km' })
    expect(rows[0].split).toBeCloseTo(300)
    expect(rows[42].label).toBe('42.2 km')
    expect(rows[42].total).toBeCloseTo(42195 * 0.3)
  })
  it('starts slower and finishes faster in a negative split', () => {
    const rows = splitTable(goal(), 'negative')
    expect(rows[0].split).toBeGreaterThan(rows[41].split)
    expect(rows[rows.length - 1].total).toBeCloseTo(goal().target_seconds!)
    const [first, second] = halves(goal(), 'negative')!
    expect(first).toBeGreaterThan(second)
    expect(first + second).toBeCloseTo(goal().target_seconds!)
  })
  it('splits swims per 100 m and rides per 5 km, and needs a target', () => {
    expect(splitTable(goal({ sport: 'swimming', distance_meters: 400, target_seconds: 400 }), 'even').map((r) => r.label)).toEqual(['100 m', '200 m', '300 m', '400 m'])
    expect(splitTable(goal({ sport: 'cycling', distance_meters: 40000, target_seconds: 3600 }), 'even')).toHaveLength(8)
    expect(splitTable(goal({ target_seconds: null }), 'even')).toEqual([])
  })
})

describe('comparing campaigns', () => {
  const today = at(2026, 3, 1)
  const weeks = campaignWeeks({ start_date: '2026-01-05', end_date: '2026-04-12' }, [
    activity({ date: '2026-01-06T08:00:00', duration_seconds: 3600 }),
    activity({ date: '2026-02-24T08:00:00', duration_seconds: 7200 }),
  ], today)
  it('lines weeks up by weeks to race day', () => {
    const aligned = alignedWeeks(weeks)
    expect(aligned[0].offset).toBe(-13)
    expect(aligned[aligned.length - 1].offset).toBe(0)
    expect(currentOffset(weeks)).toBe(-6)
  })
  it('totals the weeks done, up to a point', () => {
    expect(campaignTotals(weeks)).toMatchObject({ seconds: 10800, count: 2, biggestWeek: 2 })
    expect(campaignTotals(weeks, -10).seconds).toBe(3600)
  })
})

describe('tune-up races', () => {
  it('offers races that are not a goal yet, as linked B goals', () => {
    const half = activity({ id: 2, name: 'Egmond Half', kind: 'race', date: '2026-01-11T10:00:00', distance_meters: 21150 })
    const races = tuneUpRaces([activity({ id: 1 }), half, activity({ id: 3, kind: 'race', excluded: true })], [goal({ activity_id: 9 })])
    expect(races.map((a) => a.id)).toEqual([2])
    expect(tuneUpRaces([half], [goal({ activity_id: 2 })])).toEqual([])
    // Only races of the campaign's sport
    const ride = activity({ id: 4, kind: 'race', sport: 'cycling' })
    expect(tuneUpRaces([half, ride], [goal({ priority: 'A', sport: 'running' })]).map((a) => a.id)).toEqual([2])
    // A triathlon campaign takes both
    expect(tuneUpRaces([half, ride], [goal({ priority: 'A', sport: 'triathlon' })]).map((a) => a.id)).toEqual([2, 4])
    expect(tuneUpGoal(half, 7)).toMatchObject({ name: 'Egmond Half', date: '2026-01-11', priority: 'B', campaign_id: 7, distance_meters: 21150 })
  })
})

describe('predicted finish', () => {
  it('extrapolates from the effort that predicts the fastest time', () => {
    const p = predictFrom([effort(5000, 1200, '2026-02-01'), effort(21097.5, 5400, '2026-02-15'), effort(1000, 200, '2026-02-01')], MARATHON)!
    expect(p.source.distance_meters).toBe(21097.5)
    expect(p.seconds).toBeCloseTo(5400 * 2 ** 1.06, -1)
    expect(predictFrom([effort(1000, 200, '2026-02-01')], MARATHON)).toBeNull()
    // A slow effort at the exact distance does not hide a fast one nearby
    const fast10k = predictFrom([effort(21097.5, 8000, '2026-02-15'), effort(10000, 2500, '2026-02-01')], 21097.5)!
    expect(fast10k.source.distance_meters).toBe(10000)
    expect(fast10k.seconds).toBeCloseTo(2500 * 2.10975 ** 1.06, -1)
  })
  it('leaves trail runs out of a road prediction', () => {
    const trail = { ...effort(21097.5, 8300, '2026-02-15'), sport: 'trail_running' } as BestEffortRow
    const road = effort(21097.5, 5760, '2025-11-01')
    const runs = [{ date: '2026-02-01T08:00:00', sport: 'running', distance_meters: 10000, load: 50 }]
    expect(predictToday(goal({ distance_meters: 21097.5 }), [trail, road], at(2026, 3, 1), runs)?.source).toBe(road)
    expect(predictToday(goal({ sport: 'trail_running', distance_meters: 21097.5 }), [trail], at(2026, 3, 1), runs)?.source).toBe(trail)
  })
  it('looks back a year and corrects for the fitness since', () => {
    const old = effort(21097.5, 5760, '2025-06-01')
    const half = goal({ distance_meters: 21097.5 })
    // Training steadily up to the effort, then nothing for months: slower now, within 8%
    const daily = (from: Date, days: number, load: number) =>
      Array.from({ length: days }, (_, i) => ({ date: `${new Date(from.getTime() + i * 864e5).toISOString().slice(0, 10)}T08:00:00`, sport: 'running', distance_meters: 8000, load }))
    const fit = daily(new Date(Date.UTC(2025, 1, 1)), 120, 60)
    const detrained = predictToday(half, [old], at(2026, 3, 1), fit)!
    expect(detrained.source).toBe(old)
    expect(detrained.factor).toBeGreaterThan(1)
    expect(detrained.seconds).toBeLessThanOrEqual(5760 * 1.08 + 1)
    // Fitter now than then: faster
    const fitter = predictToday(half, [old], at(2026, 3, 1), [...daily(new Date(Date.UTC(2025, 4, 20)), 10, 30), ...daily(new Date(Date.UTC(2025, 11, 1)), 90, 80)])!
    expect(fitter.factor).toBeLessThan(1)
    // Without runs: only the last 12 weeks, as before
    expect(predictToday(half, [old], at(2026, 3, 1))).toBeNull()
  })
  it('follows the campaign week by week', () => {
    const points = predictionTrend(goal(), { start_date: '2026-01-05', end_date: '2026-04-12' }, [
      effort(21097.5, 5700, '2026-01-10'),
      effort(21097.5, 5400, '2026-02-15'),
    ], at(2026, 3, 1))
    expect(points[0].seconds).toBeGreaterThan(points[points.length - 1].seconds)
    expect(points[points.length - 1].day).toEqual(at(2026, 3, 1))
  })
  it('only predicts running races and PRs over a distance', () => {
    expect(canPredict(goal())).toBe(true)
    expect(canPredict(goal({ sport: 'cycling' }))).toBe(false)
    expect(canPredict(goal({ kind: 'pr' }))).toBe(true)
    expect(canPredict(goal({ kind: 'pr', distance_meters: null }))).toBe(false)
    expect(predictionText(goal(), 11550)).toBe('Predicted 3h 12m 30s, 2:30 under target')
    const efforts = [effort(21097.5, 5400, '2026-02-15'), { ...effort(40000, 3600, '2026-02-15'), sport: 'cycling' } as BestEffortRow]
    expect(predictToday(goal(), efforts, at(2026, 3, 1))?.seconds).toBeCloseTo(5400 * 2 ** 1.06, -1)
    expect(predictToday(goal(), efforts, at(2026, 9, 1))).toBeNull()
  })
})

describe('weekly distance in the prediction', () => {
  const run = (date: string, km: number, sport = 'running') => ({ date, sport, distance_meters: km * 1000 })
  it('averages the running of the last 12 weeks', () => {
    const runs = [run('2026-02-20T08:00:00', 30), run('2026-01-10T08:00:00', 30), run('2026-02-21T08:00:00', 100, 'cycling'), run('2025-10-01T08:00:00', 500)]
    expect(weeklyRunning(runs, at(2026, 3, 1))).toBeCloseTo(5000)
  })
  it('keeps Riegel with enough distance and slows down with too little', () => {
    expect(volumeExponent(MARATHON, null)).toBe(1.06)
    expect(volumeExponent(MARATHON, 1.5 * MARATHON)).toBe(1.06)
    expect(volumeExponent(MARATHON, 100000)).toBe(1.06)
    expect(volumeExponent(MARATHON, 0)).toBeCloseTo(1.16)
    expect(volumeExponent(MARATHON, 0.75 * MARATHON)).toBeCloseTo(1.11)
  })
  it('only adjusts a race longer than the effort', () => {
    const half = [effort(21097.5, 5400, '2026-02-15')]
    const low = predictFrom(half, MARATHON, 20000)!
    const high = predictFrom(half, MARATHON, 70000)!
    expect(low.seconds).toBeGreaterThan(high.seconds)
    expect(high.seconds).toBeCloseTo(5400 * 2 ** 1.06, -1)
    expect(predictFrom(half, 10000, 0)!.exponent).toBe(1.06)
    expect(volumeText(low)).toBe('20 km a week, which adds 9 min')
    expect(volumeText(high)).toBe('70 km a week, enough for the distance')
    expect(volumeText({ ...high, weeklyMeters: null })).toBeNull()
    expect(volumeText({ ...low, method: 'vdot', volumeSeconds: 0 })).toBeNull()
    expect(volumeText({ ...low, method: 'personal', volumeSeconds: -200 })).toBe('20 km a week, which takes off 3 min')
    const personal = { ...high, method: 'personal' as const }
    expect(predictionSummary(goal(), personal)).toMatch(/^Predicted .*, from your best effort of the last year, adjusted to your fitness now, and 70 km a week\.$/)
    expect(predictionSummary(goal(), { ...personal, weeklyMeters: null })).toMatch(/^Predicted .*, from your best effort of the last 12 weeks\.$/)
    expect(predictionSummary(goal(), { ...personal, method: 'vdot' })).toMatch(/^Predicted .*, from your best effort of the last year by VDOT, adjusted to your fitness now\.$/)
    expect(predictionSummary(goal(), { ...personal, method: 'volume', weeklyMeters: 52000 })).toMatch(/from your 52 km a week and training pace of the last 8 weeks \(Tanda\)\.$/)
  })
  it('follows the weekly distance week by week', () => {
    const efforts = [effort(21097.5, 5400, '2026-01-04')]
    const runs = Array.from({ length: 8 }, (_, i) => run(`2026-0${i < 4 ? 1 : 2}-${String(5 + (i % 4) * 7).padStart(2, '0')}T08:00:00`, 60))
    const points = predictionTrend(goal(), { start_date: '2026-01-05', end_date: '2026-04-12' }, efforts, at(2026, 3, 1), runs)
    expect(points[0].weeklyMeters).toBeCloseTo(5000)
    expect(points[points.length - 1].weeklyMeters).toBeCloseTo(40000)
    expect(points[0].seconds).toBeGreaterThan(points[points.length - 1].seconds)
    expect(predictToday(goal(), efforts, at(2026, 3, 1), runs)?.weeklyMeters).toBeCloseTo(40000)
  })
})

describe('calendar', () => {
  it('has an all-day event per dated goal', () => {
    const ics = goalsCalendar([goal({ notes: 'Pacer, 3:15; start wave 2' }), goal({ id: 2, kind: 'pr', name: 'Sub-20 5K', date: null })], new Date(Date.UTC(2026, 0, 1)))
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('DTSTART;VALUE=DATE:20260412\r\nDTEND;VALUE=DATE:20260413')
    expect(ics).toContain('SUMMARY:Rotterdam Marathon · target 3h 15m 00s')
    expect(ics).toContain('LOCATION:Rotterdam')
    expect(ics).toContain('Pacer\\, 3:15\\; start wave 2')
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1)
    expect(ics.split('\r\n').every((line) => line.length <= 75)).toBe(true)
  })
})
