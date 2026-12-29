import { describe, expect, it } from 'vitest'
import { schemeText, suggestCampaignLength, suggestSchemes, withinLimits } from '../../src/goals/campaignSchemes'
import { campaignPhases } from '../../src/goals/campaignTools'
import { canSuggest, CYCLING_PROFILE, profileFor } from '../../src/goals/profiles'
import { balancedRidePeak, longRideSeconds, rideEfforts, rideShows, rideTimeText } from '../../src/goals/profiles/cycling'
import { campaignSuggestedWeek, matchRuns, needsEfforts, paceSourceText, progressText, suggestedWeek } from '../../src/goals/suggestedWeek'
import type { SuggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { CampaignScheme, Goal, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const HOUR = 3600
const day = (s: string) => new Date(`${s}T00:00:00`)
const goal = (fields: Partial<Goal> = {}) =>
  ({ id: 1, campaign_id: 1, kind: 'race', name: 'Gran Fondo', sport: 'cycling', distance_meters: 100000, target_seconds: null, date: '2026-04-26', priority: 'A', ...fields }) as Goal
/** 16 weeks: 5 Jan through 26 Apr 2026, race on the last day. */
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }

const ride = (date: string, hours: number, fields: Partial<TrainingActivity> = {}) =>
  trainingActivity({ name: 'Ride', sport: 'cycling', date: `${date}T08:00:00`, moving_seconds: hours * HOUR, distance_meters: hours * 25000, load: 40, ...fields })

/** Three rides a week, `perWeek` hours together, in the 12 weeks before `until`, with runs that must not count. */
function cyclist(until: Date, perWeek = 6, fields: Partial<TrainingActivity> = {}): TrainingActivity[] {
  return Array.from({ length: 84 }, (_, i) => i).flatMap((i) => {
    const date = dayKey(addDays(until, i - 84))
    if (i % 7 === 1 || i % 7 === 3 || i % 7 === 6) return [ride(date, perWeek / 3, fields)]
    return i % 7 === 2 ? [trainingActivity({ date: `${date}T08:00:00`, moving_seconds: 3000, load: 50 })] : []
  })
}

const week = (today: string, main = goal(), options: Parameters<typeof suggestedWeek>[3] = {}, activities = cyclist(day('2026-01-05'))) => {
  const w = suggestedWeek(CAMPAIGN, main, activities, { today: day(today), maxHr: 190, ...options })
  expect(w?.kind).toBe('week')
  return w as SuggestedWeek
}

describe('the cycling profile', () => {
  it('leads rides over a distance, counted in time', () => {
    expect(profileFor(goal())).toBe(CYCLING_PROFILE)
    expect(canSuggest(goal({ distance_meters: null }))).toBe(false)
    expect(needsEfforts(goal())).toBe(false)
    expect(CYCLING_PROFILE.volumeOf(ride('2026-01-01', 2))).toBe(2 * HOUR)
  })

  it('writes time in minutes, and hours from one hour', () => {
    expect([0, 2700, 3590, 5400, 5520].map(rideTimeText)).toEqual(['0 min', '45 min', '1:00 h', '1:30 h', '1:30 h'])
    expect(progressText(2700, 4 * HOUR, CYCLING_PROFILE)).toBe('45 min of ≈ 4:00 h')
    expect(progressText(2 * HOUR, 4 * HOUR, CYCLING_PROFILE)).toBe('2:00 of ≈ 4:00 h')
  })

  it('grows the peak week and the long ride with how long the race takes', () => {
    expect([1, 4, 10].map((h) => balancedRidePeak(h * HOUR) / HOUR)).toEqual([4.5, 9, 14])
    expect(longRideSeconds(2 * HOUR, 'Base', 4 * HOUR)).toBe(1.5 * HOUR)
    expect(longRideSeconds(12 * HOUR, 'Peak', 4 * HOUR)).toBeCloseTo(3.2 * HOUR, -3)
    expect(longRideSeconds(20 * HOUR, 'Peak', 10 * HOUR)).toBe(5 * HOUR)
  })

  it('tapers two weeks at most', () => {
    expect(campaignPhases(CAMPAIGN, goal({ distance_meters: 200000 })).find((p) => p.name === 'Taper')).toMatchObject({ firstWeek: 15, lastWeek: 16 })
  })
})

describe('efforts', () => {
  const today = day('2026-02-01')
  it('come from recent power, else the maximum heart rate, else words', () => {
    const power = (watts: number) => [ride('2026-01-20', 1, { power_curve: { '1200': watts } })]
    expect(rideEfforts(power(200), 190, 4 * HOUR, today).text('threshold', '')).toBe('170–190 W')
    // A sensor that only recorded zeros is no power
    const zeros = rideEfforts(power(0), 190, 4 * HOUR, today)
    expect([zeros.source, zeros.text('easy', '')]).toEqual(['heart_rate', '114–143 bpm'])
    expect(rideEfforts([], null, 4 * HOUR, today).text('easy', 'easy going')).toBe('easy going')
  })
  it('say where they come from', () => {
    expect(paceSourceText('power', goal())).toMatch(/FTP/)
    expect(paceSourceText('heart_rate', goal())).toMatch(/maximum heart rate/)
    expect(paceSourceText('effort', goal())).toMatch(/heart-rate monitor/)
  })
})

describe('a suggested week of riding', () => {
  it('starts with endurance rides from the time ridden lately', () => {
    const w = week('2026-01-07')
    expect(w.phase).toBe('Base')
    expect(w.baselineVolume).toBeCloseTo(6 * HOUR)
    expect(w.plannedVolume).toBeCloseTo(6 * HOUR * 1.08, -3)
    expect(w.sessions.map((s) => s.title)).toEqual(['Long ride', 'Endurance ride with cadence drills', 'Endurance ride'])
    expect(w.paceSource).toBe('heart_rate')
  })

  it('peaks with race effort in the long ride for a long race, intervals for a short one', () => {
    const riding = cyclist(day('2026-04-06'))
    const long = week('2026-04-08', goal(), {}, riding)
    expect(long.phase).toBe('Peak')
    expect(long.sessions[0].detail).toMatch(/with \d × 20 min at 133–152 bpm in the second half$/)
    expect(long.sessions.map((s) => s.type)).toContain('tempo')
    const short = week('2026-04-08', goal({ distance_meters: 30000 }), {}, riding)
    expect(short.sessions.map((s) => s.type)).toContain('intervals')
    expect(short.sessions[0].detail).not.toMatch(/second half/)
  })

  it('ends with a leg opener and the race, at the target speed', () => {
    const w = week('2026-04-22', goal({ target_seconds: 4 * HOUR }), {}, cyclist(day('2026-04-20')))
    expect(w.sessions.map((s) => s.type)).toEqual(['shakeout', 'easy', 'race'])
    expect(w.sessions[2].detail).toBe('100 km at 133–152 bpm, target 4:00:00 (25.0 km/h)')
  })

  it('takes the maximum heart rate through the campaign too', () => {
    const w = campaignSuggestedWeek({ ...CAMPAIGN, goals: [goal()] }, cyclist(day('2026-01-05')), null, new Set(), day('2026-01-07'), null, false, 190) as SuggestedWeek
    expect(w.sessions[0].detail).toMatch(/114–143 bpm/)
  })
})

describe('ticking rides off', () => {
  const threshold = { type: 'tempo' as const, volume: HOUR, minVolume: 0.8 * HOUR, maxPace: null, minHardSeconds: 20 * 60 * 0.7 }
  const easy = { type: 'easy' as const, volume: HOUR, minVolume: 0.7 * HOUR, maxPace: null }
  const zones = (hardMinutes: number, estimated = false) => ({ zone_seconds: [0, 0, 2000, hardMinutes * 60, 0], zones_estimated: estimated })
  const done = (r: TrainingActivity) => matchRuns([threshold, easy], [r], CYCLING_PROFILE).done.map(Boolean)

  it('counts a hard session its heart rate shows, without an intensity', () => {
    expect(done(ride('2026-01-06', 1, zones(20)))).toEqual([true, false])
    expect(done(ride('2026-01-06', 1, zones(12)))).toEqual([false, true])
  })
  it('does not trust estimated zones, nor the hills of a much longer ride', () => {
    expect(rideShows(threshold, ride('2026-01-06', 1, zones(20, true)))).toBe(false)
    expect(rideShows(threshold, ride('2026-01-06', 3, zones(40)))).toBe(false)
  })
  it('takes the rider’s word when the intensity is set', () => {
    expect(done(ride('2026-01-06', 1, { intensity: 'tempo' }))).toEqual([true, false])
    expect(done(ride('2026-01-06', 0.5, { intensity: 'tempo' }))).toEqual([false, false])
  })
})

describe('cycling schemes and campaign length', () => {
  const today = day('2026-01-05')
  const suggest = (chosen: CampaignScheme | null = null) =>
    suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), cyclist(today), { today, chosen })!

  it('are planned and stored in time, within the limits', () => {
    const s = suggest()
    expect(s.schemes).toHaveLength(3)
    for (const x of s.schemes) {
      expect(x.scheme.peak_weekly_meters).toBeUndefined()
      expect(x.scheme.peak_weekly_seconds! % 900).toBe(0)
      expect(withinLimits(x.risk, CYCLING_PROFILE)).toBe(true)
      expect(x.weeks[x.weeks.length - 1].longVolume).toBe(4 * HOUR)
    }
    expect(s.schemes[1].summary).toMatch(/^\d rides a week, up to \d+:\d\d h/)
  })

  it('leave out a scheme chosen for a sport counted in metres', () => {
    const run: CampaignScheme = { key: 'balanced', runs_per_week: 4, peak_weekly_meters: 50000, ramp: 0.07, hard_build: 1, hard_peak: 2 }
    expect(suggest(run).chosen).toBeNull()
    expect(suggest(suggest().schemes[0].scheme).chosen).not.toBeNull()
    expect(schemeText(run, CYCLING_PROFILE)).toBe('Committed: 4 rides a week, 1 hard session a week, 2 at the peak')
    expect(week('2026-01-07', goal(), { scheme: run }).sessions).toHaveLength(3)
  })

  it('tune the length to how long the race takes', () => {
    const length = suggestCampaignLength(goal(), cyclist(day('2025-11-03'), 9), { today: day('2025-11-03') })!
    expect([length.tailored, length.suggested.weeks]).toEqual([true, 12])
  })
})
