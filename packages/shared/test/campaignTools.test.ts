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
  predictFrom,
  predictionText,
  predictionTrend,
  predictToday,
  splitTable,
  taperWeeks,
  tuneUpGoal,
  tuneUpRaces,
} from '../src/campaignTools'
import { campaignCompareChart, predictionChart, withPhaseBands } from '../src/charts/campaigns'
import type { Chart } from '../src/charts/theme'
import { campaignWeeks } from '../src/goals'
import type { BestEffortRow, CampaignActivity, Goal } from '../src/types'
import { at } from './factories'

const MARATHON = 42195

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1, kind: 'race', name: 'Rotterdam Marathon', sport: 'running', distance_meters: MARATHON,
    target_seconds: 3 * 3600 + 15 * 60, date: '2026-04-12', location: 'Rotterdam', priority: 'A', notes: null,
    campaign_id: null, campaign_name: null, activity_id: null, marked_race: false, created_at: '2026-01-01T00:00:00',
    status: 'upcoming', result_seconds: null, result_activity_id: null, result_date: null, ...fields,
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
  it('counts back from race day: taper by distance, three peak weeks, then build and base', () => {
    expect([taperWeeks(MARATHON), taperWeeks(21097.5), taperWeeks(5000), taperWeeks(null)]).toEqual([3, 2, 1, 2])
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
  })
  it('keeps the taper in a short campaign', () => {
    const phases = campaignPhases({ start_date: '2026-03-23', end_date: '2026-04-12' }, goal())
    expect(phases.map((p) => p.name)).toEqual(['Taper'])
  })
  it('draws them as bands', () => {
    const chart: Chart = [[{ type: 'bar', x: ['2025-12-22', '2026-04-06'], y: [1, 2] }], {}]
    const [, layout] = withPhaseBands(chart, campaignPhases(campaign, goal()))
    expect(layout.shapes).toHaveLength(4)
    expect(layout.annotations!.map((a: { text?: string }) => a.text)).toEqual(['Base', 'Build', 'Peak', 'Taper'])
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
  it('charts them side by side', () => {
    const [traces] = campaignCompareChart([{ name: 'Now', weeks }, { name: 'Before', weeks }])
    expect(traces).toHaveLength(2)
  })
})

describe('tune-up races', () => {
  it('offers races that are not a goal yet, as linked B goals', () => {
    const half = activity({ id: 2, name: 'Egmond Half', kind: 'race', date: '2026-01-11T10:00:00', distance_meters: 21150 })
    const races = tuneUpRaces([activity({ id: 1 }), half, activity({ id: 3, kind: 'race', excluded: true })], [goal({ activity_id: 9 })])
    expect(races.map((a) => a.id)).toEqual([2])
    expect(tuneUpRaces([half], [goal({ activity_id: 2 })])).toEqual([])
    expect(tuneUpGoal(half, 7)).toMatchObject({ name: 'Egmond Half', date: '2026-01-11', priority: 'B', campaign_id: 7, distance_meters: 21150 })
  })
})

describe('predicted finish', () => {
  it('extrapolates from the effort closest in distance', () => {
    const p = predictFrom([effort(5000, 1200, '2026-02-01'), effort(21097.5, 5400, '2026-02-15'), effort(1000, 200, '2026-02-01')], MARATHON)!
    expect(p.source.distance_meters).toBe(21097.5)
    expect(p.seconds).toBeCloseTo(5400 * 2 ** 1.06, -1)
    expect(predictFrom([effort(1000, 200, '2026-02-01')], MARATHON)).toBeNull()
  })
  it('follows the campaign week by week', () => {
    const points = predictionTrend(goal(), { start_date: '2026-01-05', end_date: '2026-04-12' }, [
      effort(21097.5, 5700, '2026-01-10'),
      effort(21097.5, 5400, '2026-02-15'),
    ], at(2026, 3, 1))
    expect(points[0].seconds).toBeGreaterThan(points[points.length - 1].seconds)
    expect(points[points.length - 1].day).toEqual(at(2026, 3, 1))
    const [traces, layout] = predictionChart(points, goal().target_seconds)
    expect(traces).toHaveLength(1)
    expect(layout.shapes).toHaveLength(1)
  })
  it('only predicts running races over a distance', () => {
    expect(canPredict(goal())).toBe(true)
    expect(canPredict(goal({ sport: 'cycling' }))).toBe(false)
    expect(canPredict(goal({ kind: 'pr' }))).toBe(false)
    expect(predictionText(goal(), 11550)).toBe('Predicted 3h 12m 30s, 2:30 under target')
    const efforts = [effort(21097.5, 5400, '2026-02-15'), { ...effort(40000, 3600, '2026-02-15'), sport: 'cycling' } as BestEffortRow]
    expect(predictToday(goal(), efforts, at(2026, 3, 1))).toBeCloseTo(5400 * 2 ** 1.06, -1)
    expect(predictToday(goal(), efforts, at(2026, 9, 1))).toBeNull()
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
