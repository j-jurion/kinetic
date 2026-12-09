import { describe, expect, it } from 'vitest'
import {
  BALANCED_HISTORY_CAP,
  balancedPeak,
  chanceText,
  hardText,
  mostWeeklyRunning,
  pickedLength,
  sameScheme,
  schemeText,
  schemeWeeks,
  suggestCampaignLength,
  suggestSchemes,
  usualCampaignWeeks,
} from '../src/campaignSchemes'
import { ON_TRACK_CHANCE } from '../src/fitnessProjection'
import { campaignSuggestedWeek, LIGHT_WEEK_FACTOR, MIN_WEEK_METERS, phaseRamp, rampedVolume, TAPER_FACTORS } from '../src/suggestedWeek'
import { addDays, dayKey } from '../src/training'
import type { BestEffortRow, CampaignScheme, Goal, TrainingActivity } from '../src/types'
import { trainingActivity } from './factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const iso = (d: Date) => `${dayKey(d)}T08:00:00`

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1,
    campaign_id: 1,
    campaign_name: null,
    kind: 'race',
    name: 'City Half',
    sport: 'running',
    distance_meters: 21097.5,
    target_seconds: null,
    date: '2026-04-26',
    location: null,
    priority: 'A',
    notes: null,
    activity_id: null,
    marked_race: false,
    created_at: '2025-12-01T00:00:00',
    status: 'upcoming',
    result_seconds: null,
    result_activity_id: null,
    result_date: null,
    ...fields,
  } as Goal
}

/** 16 weeks: 5 Jan through 26 Apr 2026, race on the last day. */
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }
const TODAY = day('2026-01-05')

const scheme = (fields: Partial<CampaignScheme> = {}): CampaignScheme => ({
  key: 'balanced',
  runs_per_week: 4,
  peak_weekly_meters: 50000,
  ramp: 0.07,
  hard_build: 1,
  hard_peak: 2,
  ...fields,
})

/**
 * Six months of running before TODAY: `perWeek` metres a week in 4 runs at heart rate 150,
 * and a 5 km effort every week in `seconds5k`.
 */
function history(perWeek = 30000, seconds5k = 1500) {
  const activities: TrainingActivity[] = []
  const efforts: BestEffortRow[] = []
  const from = addDays(TODAY, -26 * 7)
  for (let i = 0; i < 26 * 7; i++) {
    const d = addDays(from, i)
    if (i % 7 === 1 || i % 7 === 3 || i % 7 === 5 || i % 7 === 6) {
      const meters = perWeek / 4
      activities.push(
        trainingActivity({ date: iso(d), distance_meters: meters, moving_seconds: meters / 3.3, avg_speed_ms: 3.3, avg_heart_rate: 150, load: (meters / 1000) * 6 }),
      )
    }
    if (i % 7 === 6) {
      efforts.push({
        id: i, activity_id: i, sport: 'running', distance_meters: 5000, duration_seconds: seconds5k, date: iso(d), year: d.getFullYear(),
        activity_name: 'Run', kind: 'training', is_race: false, elevation_gain_meters: null, parent_sport: null,
      })
    }
  }
  return { activities, efforts }
}

describe('balancedPeak', () => {
  it('is 25 to 80 km a week, more for longer races', () => {
    expect(balancedPeak(5000)).toBe(27000)
    expect(balancedPeak(21097.5)).toBe(49500)
    expect(balancedPeak(42195)).toBe(79000)
    expect(balancedPeak(100000)).toBe(80000)
    expect(balancedPeak(1000)).toBe(25000)
  })
})

describe('phaseRamp and rampedVolume', () => {
  it('ramps base weeks by the scheme and build weeks 2 points less; others not', () => {
    expect(phaseRamp('Base', scheme({ ramp: 0.1 }))).toBe(0.1)
    expect(phaseRamp('Build', scheme({ ramp: 0.1 }))).toBeCloseTo(0.08)
    expect(phaseRamp('Build', scheme({ ramp: 0.04 }))).toBe(0.03)
    expect(phaseRamp('Peak', scheme())).toBe(0)
    expect(phaseRamp('Base', null)).toBe(0.07)
    expect(phaseRamp('Build', null)).toBe(0.05)
  })

  it('stops at the peak, and holds a level above it', () => {
    expect(rampedVolume(40000, 0.1, null)).toBeCloseTo(44000)
    expect(rampedVolume(48000, 0.1, 50000)).toBe(50000)
    expect(rampedVolume(60000, 0.1, 50000)).toBe(60000)
  })
})

describe('schemeWeeks', () => {
  const weeks = schemeWeeks(scheme(), CAMPAIGN, goal(), 30000)

  it('covers every campaign week with its phase', () => {
    expect(weeks).toHaveLength(16)
    expect(weeks.map((w) => w.phase)).toEqual([
      ...Array(6).fill('Base'),
      ...Array(5).fill('Build'),
      ...Array(3).fill('Peak'),
      ...Array(2).fill('Taper'),
    ])
    expect(weeks[0].start).toEqual(day('2026-01-05'))
  })

  it('ramps up to the peak with a lighter fourth week, holds it and tapers', () => {
    expect(weeks[0].meters).toBeCloseTo(30000 * 1.07)
    expect(weeks[3].light).toBe(true)
    expect(weeks[3].meters).toBeCloseTo(weeks[2].meters * LIGHT_WEEK_FACTOR)
    expect(weeks[4].meters).toBeCloseTo(weeks[2].meters * 1.07)
    expect(Math.max(...weeks.map((w) => w.meters))).toBeLessThanOrEqual(50000)
    expect(weeks[13].meters).toBe(50000)
    expect(weeks[14].meters).toBeCloseTo(50000 * TAPER_FACTORS[1])
    expect(weeks[15].meters).toBeCloseTo(50000 * TAPER_FACTORS[0])
  })

  it('has the hard sessions of each phase, the race as race week\'s long run', () => {
    expect(weeks[0].hard).toBe(0)
    expect(weeks[7].hard).toBe(1)
    expect(weeks[12].hard).toBe(2)
    expect(weeks[15].longMeters).toBe(21097.5)
    expect(weeks[12].longMeters).toBeGreaterThan(weeks[0].longMeters)
  })

  it('starts from a later week, and from at least the minimum', () => {
    const later = schemeWeeks(scheme(), CAMPAIGN, goal(), 0, 10)
    expect(later[0].week).toBe(10)
    expect(later).toHaveLength(7)
    expect(later[0].meters).toBeGreaterThanOrEqual(MIN_WEEK_METERS)
  })
})

describe('mostWeeklyRunning', () => {
  it('is the most running in 4 weeks in a row, per week', () => {
    const runs = [
      trainingActivity({ date: '2026-01-01T08:00:00', distance_meters: 20000 }),
      trainingActivity({ date: '2026-01-20T08:00:00', distance_meters: 20000 }),
      trainingActivity({ date: '2026-03-01T08:00:00', distance_meters: 10000 }),
      trainingActivity({ date: '2026-01-10T08:00:00', sport: 'cycling', distance_meters: 90000 }),
    ]
    expect(mostWeeklyRunning(runs)).toBe(10000)
    expect(mostWeeklyRunning([])).toBe(0)
  })
})

describe('suggestSchemes', () => {
  const runner = history()

  it('suggests nothing without a running race goal or after the campaign', () => {
    expect(suggestSchemes({ ...CAMPAIGN, goals: [] }, null, runner.activities, { today: TODAY })).toBeNull()
    const cycling = goal({ sport: 'cycling' })
    expect(suggestSchemes({ ...CAMPAIGN, goals: [cycling] }, cycling, runner.activities, { today: TODAY })).toBeNull()
    expect(suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), runner.activities, { today: day('2026-05-01') })).toBeNull()
  })

  it('without efforts: lighter, balanced and with margin, without projections', () => {
    const result = suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), runner.activities, { today: TODAY })!
    expect(result.schemes.map((s) => s.label)).toEqual(['Lighter', 'Balanced', 'With margin'])
    expect(result.schemes.every((s) => s.projection === null && s.verdict === null && s.chance === null)).toBe(true)
    const peaks = result.schemes.map((s) => s.scheme.peak_weekly_meters)
    expect(peaks[0]).toBeLessThan(peaks[1])
    expect(peaks[1]).toBeLessThan(peaks[2])
    expect(result.baselineMeters).toBeCloseTo(30000)
    expect(result.schemes[2].scheme.runs_per_week).toBeGreaterThan(result.schemes[1].scheme.runs_per_week)
    expect(result.schemes[2].notes.some((n) => n.startsWith('Steep'))).toBe(true)
  })

  it('keeps the peaks within reach of the most ever run', () => {
    const result = suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), runner.activities, { today: TODAY })!
    expect(result.schemes[1].scheme.peak_weekly_meters).toBeLessThanOrEqual(30000 * BALANCED_HISTORY_CAP + 500)
  })

  it('finds the lightest scheme that is on track for a reachable target', () => {
    const today = history().efforts
    // Half marathon equivalent of a 25:00 5 km is about 1:56; aim a bit slower
    const target = goal({ target_seconds: 2 * 3600 + 5 * 60 })
    const result = suggestSchemes({ ...CAMPAIGN, goals: [target] }, target, runner.activities, { efforts: today, maxHr: 190, today: TODAY })!
    const [just, balanced] = result.schemes
    expect(just.label).toBe('Just enough')
    expect(just.verdict).toBe('on_track')
    expect(just.chance!).toBeGreaterThanOrEqual(ON_TRACK_CHANCE)
    expect(just.scheme.peak_weekly_meters).toBeLessThanOrEqual(balanced.scheme.peak_weekly_meters)
    expect(just.projection!.seconds).toBeGreaterThanOrEqual(balanced.projection!.seconds)
    expect(result.realisticSeconds).toBeNull()
  })

  it('says what is realistic when no scheme makes the target', () => {
    const fast = goal({ target_seconds: 3600 + 30 * 60 })
    const result = suggestSchemes({ ...CAMPAIGN, goals: [fast] }, fast, runner.activities, { efforts: runner.efforts, maxHr: 190, today: TODAY })!
    // Still a lighter option below Balanced
    expect(result.schemes.map((s) => s.label)).toEqual(['Lighter', 'Balanced', 'With margin'])
    expect(result.schemes[0].scheme.peak_weekly_meters).toBeLessThan(result.schemes[1].scheme.peak_weekly_meters)
    expect(result.schemes.every((s) => s.verdict === 'unlikely')).toBe(true)
    expect(result.realisticSeconds).toBeCloseTo(result.schemes[2].projection!.seconds)
  })

  it('plays out the chosen scheme with its own values', () => {
    const chosen = scheme({ key: 'with_margin', peak_weekly_meters: 33000, runs_per_week: 5 })
    const result = suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), runner.activities, { today: TODAY, chosen })!
    expect(result.chosen!.scheme).toBe(chosen)
    expect(result.chosen!.peakMeters).toBeLessThanOrEqual(33000)
    expect(sameScheme(result.chosen!.scheme, chosen)).toBe(true)
    expect(sameScheme(result.schemes[2].scheme, chosen)).toBe(false)
  })
})

describe('suggestCampaignLength', () => {
  const runner = history()
  const race = (fields: Partial<Goal> = {}) => goal({ campaign_id: null, ...fields })
  const weeksOf = (s: { choices: { weeks: number }[] }) => s.choices.map((c) => c.weeks)

  it('knows the usual build-up per distance', () => {
    expect(usualCampaignWeeks(5000)).toEqual({ usual: 8, least: 6 })
    expect(usualCampaignWeeks(21097.5)).toEqual({ usual: 12, least: 10 })
    expect(usualCampaignWeeks(42195)).toEqual({ usual: 16, least: 12 })
    expect(usualCampaignWeeks(100000)).toEqual({ usual: 20, least: 16 })
  })

  it('without a dated running race: three plain lengths from this week, and why', () => {
    const none = suggestCampaignLength(null, runner.activities, { today: day('2026-01-07') })!
    expect(none.tailored).toBe(false)
    expect(weeksOf(none)).toEqual([8, 12, 16])
    expect(none.choices.map((c) => c.key)).toEqual(['shorter', 'suggested', 'longer'])
    expect(dayKey(none.suggested.start)).toBe('2026-01-05')
    expect(dayKey(none.suggested.end)).toBe('2026-03-29')
    expect(none.reason).toBe('Pick a goal to tune the length to it.')
    expect(suggestCampaignLength(race({ date: null }), runner.activities, { today: TODAY })!.reason).toMatch(/has no date yet/)
    expect(suggestCampaignLength(race({ sport: 'cycling' }), runner.activities, { today: TODAY })!.reason).toMatch(/not a running race/)
  })

  it('suggests nothing after race day', () => {
    expect(suggestCampaignLength(race({ date: '2025-12-01' }), runner.activities, { today: TODAY })).toBeNull()
  })

  it('without a target: the usual weeks, the least and a few more, all ending on race day', () => {
    const s = suggestCampaignLength(race(), runner.activities, { today: TODAY })!
    expect(s.tailored).toBe(true)
    expect(weeksOf(s)).toEqual([10, 12, 16])
    expect(s.choices.map((c) => c.label)).toEqual(['Shorter', 'Suggested', 'Longer'])
    expect(s.choices.every((c) => dayKey(c.end) === '2026-04-26' && c.start.getDay() === 1)).toBe(true)
    expect(dayKey(s.suggested.start)).toBe('2026-02-02')
    expect(s.suggested.chance).toBeNull()
    expect(s.reason).toBe('The usual build-up for the distance.')
    expect(s.choices[0].text).toBe('Starts 2 weeks later: the least the distance takes.')
    expect(s.choices[2].text).toBe('4 weeks more to build up gradually: all the time there is.')
  })

  it('takes longer to come back from a quiet spell', () => {
    // 50 km a week for months, then 15 km a week the last 4 weeks
    const recent = addDays(TODAY, -28)
    const comeback = [
      ...history(50000).activities.filter((a) => new Date(a.date) < recent),
      ...history(15000).activities.filter((a) => new Date(a.date) >= recent),
    ]
    const s = suggestCampaignLength(race({ date: '2026-07-26' }), comeback, { today: TODAY })!
    expect(s.suggested.weeks).toBeGreaterThan(12)
    expect(s.reason).toMatch(/^Time to build from 15 km a week to about 49.5 km/)
  })

  it('offers what fits when the race is close', () => {
    const s = suggestCampaignLength(race({ date: '2026-02-15' }), runner.activities, { today: TODAY })!
    expect(s.suggested.weeks).toBe(6)
    expect(weeksOf(s)).toEqual([4, 5, 6])
    expect(s.choices.map((c) => c.label)).toEqual(['Shortest', 'Shorter', 'Suggested'])
    expect(s.reason).toMatch(/^Only 6 weeks left/)
  })

  it('with a reachable target: the usual length, on track, each choice projected', () => {
    const target = race({ target_seconds: 2 * 3600 + 5 * 60 })
    const s = suggestCampaignLength(target, runner.activities, { efforts: runner.efforts, maxHr: 190, today: TODAY })!
    expect(s.suggested.weeks).toBe(12)
    expect(s.suggested.verdict).toBe('on_track')
    expect(s.suggested.chance!).toBeGreaterThanOrEqual(ON_TRACK_CHANCE)
    expect(s.choices.every((c) => c.seconds !== null && c.chance !== null)).toBe(true)
    expect(s.reason).toMatch(/on track for 2:05:00/)
  })

  it('keeps a pick when the choices change', () => {
    const half = suggestCampaignLength(race(), runner.activities, { today: TODAY })!
    const marathon = suggestCampaignLength(race({ distance_meters: 42195 }), runner.activities, { today: TODAY })!
    expect(pickedLength(half, null)).toBe(half.suggested)
    expect(pickedLength(half, { key: 'longer', weeks: 16 }).weeks).toBe(16)
    expect(pickedLength(marathon, { key: 'shorter', weeks: 10 })).toBe(marathon.choices[0])
  })

  it('with an unreachable target: no longer than more weeks still help, and says so', () => {
    const fast = race({ target_seconds: 3600 + 30 * 60 })
    const s = suggestCampaignLength(fast, runner.activities, { efforts: runner.efforts, maxHr: 190, today: TODAY })!
    expect(s.suggested.verdict).toBe('unlikely')
    const best = Math.max(...s.choices.map((c) => c.chance!))
    expect(s.suggested.chance!).toBeGreaterThanOrEqual(best - 0.05)
    expect(s.reason).toMatch(/chance of 1:30:00: unlikely\.$/)
  })
})

describe('the weekly suggestions with a scheme', () => {
  const runner = history(30000)
  const week = (s: CampaignScheme | null, today: Date) => {
    const w = campaignSuggestedWeek({ ...CAMPAIGN, goals: [goal()], scheme: s }, runner.activities, null, new Set(), today)
    if (!w || w.kind !== 'week') throw new Error('no week')
    return w
  }

  it('takes the runs from the scheme and stops the ramp at its peak', () => {
    const w = week(scheme({ runs_per_week: 5, peak_weekly_meters: 31000 }), day('2026-01-06'))
    expect(w.sessions).toHaveLength(5)
    expect(w.notes[0]).toContain('the peak of your scheme')
    expect(week(null, day('2026-01-06')).sessions).toHaveLength(4)
  })

  it('holds a level at or above the peak, and starts from the minimum without running', () => {
    const above = week(scheme({ peak_weekly_meters: 20000 }), day('2026-01-06'))
    expect(above.notes[0]).toContain('at or above the peak of your scheme')
    const none = campaignSuggestedWeek({ ...CAMPAIGN, goals: [goal()], scheme: scheme() }, [], null, new Set(), day('2026-01-06'))
    if (!none || none.kind !== 'week') throw new Error('no week')
    expect(none.notes.join(' ')).not.toContain('peak of your scheme')
    expect(none.notes.join(' ')).toContain('start with 15 km')
  })

  it('adds the race-specific session to build weeks with two hard sessions', () => {
    // Week 8 is a build week
    const build = day('2026-02-24')
    const two = week(scheme({ hard_build: 2, runs_per_week: 5 }), build).sessions.map((s) => s.type)
    const one = week(scheme({ hard_build: 1, runs_per_week: 5 }), build).sessions.map((s) => s.type)
    expect(two).toContain('race_pace')
    expect(one).not.toContain('race_pace')
    expect(one).toContain('tempo')
  })

  it('keeps one hard session in peak weeks of a scheme with one', () => {
    const peak = day('2026-03-24')
    const types = week(scheme({ hard_peak: 1, runs_per_week: 5 }), peak).sessions.map((s) => s.type)
    expect(types.filter((t) => t === 'tempo' || t === 'race_pace' || t === 'intervals')).toHaveLength(1)
  })
})

describe('texts', () => {
  it('describes schemes and chances', () => {
    expect(hardText(scheme())).toBe('1 hard session a week, 2 at the peak')
    expect(hardText(scheme({ hard_build: 2 }))).toBe('2 hard sessions a week from the build on')
    expect(schemeText(scheme())).toBe('Balanced: 4 runs a week, up to 50 km, 1 hard session a week, 2 at the peak')
    expect(chanceText(0.624)).toBe('62%')
    expect(chanceText(1)).toBe('99%')
    expect(chanceText(0)).toBe('1%')
  })
})
