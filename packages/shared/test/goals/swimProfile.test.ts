import { describe, expect, it } from 'vitest'
import { suggestCampaignLength, suggestSchemes, withinLimits } from '../../src/goals/campaignSchemes'
import { canSuggest, profileFor, RUNNING_PROFILE, SWIMMING_PROFILE } from '../../src/goals/profiles'
import {
  balancedSwimPeak,
  longSwimMeters,
  raceOffset,
  swimDistanceText,
  swimPaceRange,
  swimPaces,
  thresholdPace,
} from '../../src/goals/profiles/swimming'
import { campaignSuggestedWeek, MATCHING_TEXT, needsEfforts, paceSourceText, progressText, suggestedWeek } from '../../src/goals/suggestedWeek'
import type { SuggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { BestEffortRow, Goal, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const iso = (d: Date) => `${dayKey(d)}T08:00:00`

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1, campaign_id: 1, campaign_name: null, kind: 'race', name: 'Lake Swim', sport: 'swimming', distance_meters: 3800,
    target_seconds: null, date: '2026-04-26', location: null, priority: 'A', notes: null, activity_id: null, marked_race: false,
    created_at: '2025-12-01T00:00:00', status: 'upcoming', result_seconds: null, result_activity_id: null, result_date: null, ...fields,
  } as Goal
}

/** 16 weeks: 5 Jan through 26 Apr 2026, race on the last day. */
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }

function effort(distance: number, seconds: number, date: Date, swim_location: BestEffortRow['swim_location'] = 'pool'): BestEffortRow {
  return {
    id: Math.round(distance + seconds), activity_id: 1, sport: 'swimming', distance_meters: distance, duration_seconds: seconds, date: iso(date),
    year: date.getFullYear(), activity_name: 'Swim', kind: 'training', is_race: false, elevation_gain_meters: null, parent_sport: null, swim_location,
  }
}

/** Swims before `until`: `perWeek` metres a week in 3 swims, with runs on other days that must not count. */
function swimmer(until: Date, perWeek = 9000, weeks = 12): TrainingActivity[] {
  const activities: TrainingActivity[] = []
  const from = addDays(until, -weeks * 7)
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(from, i)
    if (i % 7 === 1 || i % 7 === 3 || i % 7 === 5) {
      activities.push(trainingActivity({ sport: 'swimming', date: iso(d), distance_meters: perWeek / 3, moving_seconds: perWeek / 3 / 0.9, avg_speed_ms: 0.9, load: 40 }))
    }
    if (i % 7 === 2) activities.push(trainingActivity({ sport: 'running', date: iso(d), distance_meters: 10000, moving_seconds: 3000, load: 60 }))
  }
  return activities
}

const asWeek = (w: ReturnType<typeof suggestedWeek>) => {
  expect(w?.kind).toBe('week')
  return w as SuggestedWeek
}

describe('the swimming profile', () => {
  it('leads swim races and PRs over a distance', () => {
    expect(profileFor(goal())).toBe(SWIMMING_PROFILE)
    expect(canSuggest(goal({ kind: 'pr', distance_meters: 1500 }))).toBe(true)
    expect(canSuggest(goal({ distance_meters: null }))).toBe(false)
    expect(SWIMMING_PROFILE.predicts).toBe(false)
  })

  it('writes distances in metres, kilometres from 10 km, and paces per 100 m', () => {
    expect([swimDistanceText(2430), swimDistanceText(9950), swimDistanceText(12500)]).toEqual(['2400 m', '10 km', '12.5 km'])
    expect(swimPaceRange(105, 110)).toBe('1:45–1:50 /100m')
    expect(swimPaceRange(100.2, 99.9)).toBe('1:40 /100m')
  })

  it('peaks and lengthens the long swim with the race distance', () => {
    expect([balancedSwimPeak(1500), balancedSwimPeak(3800), balancedSwimPeak(10000), balancedSwimPeak(100)]).toEqual([11000, 15500, 28000, 8000])
    expect(longSwimMeters(4000, 'Base', 1500)).toBe(1000)
    expect(longSwimMeters(8000, 'Build', 1500)).toBe(2200)
    expect(longSwimMeters(20000, 'Peak', 3800)).toBe(3800)
    expect(longSwimMeters(30000, 'Peak', 10000)).toBe(8000)
  })
})

describe('threshold pace', () => {
  const today = day('2026-02-01')
  it('is the speed between the best 200 m and 400 m in the pool of the last 12 weeks', () => {
    const efforts = [effort(200, 190, day('2026-01-10')), effort(200, 180, day('2026-01-20')), effort(400, 380, day('2026-01-15'))]
    expect(thresholdPace(efforts, today)).toBe(100)
  })
  it('leaves out open-water swims, old efforts and times that make no sense', () => {
    const base = [effort(200, 180, day('2026-01-20')), effort(400, 380, day('2026-01-15'))]
    expect(thresholdPace([...base, effort(400, 300, day('2026-01-16'), 'open_water')], today)).toBe(100)
    expect(thresholdPace([...base, effort(400, 370, day('2025-10-01'))], today)).toBe(100)
    expect(thresholdPace([effort(200, 180, day('2026-01-20'))], today)).toBeNull()
    expect(thresholdPace([effort(200, 180, day('2026-01-20')), effort(400, 350, day('2026-01-20'))], today)).toBeNull()
  })
  it('sets the training paces around it', () => {
    const p = swimPaces(100, 3800)
    expect(raceOffset(3800)).toBe(3)
    expect(p.race[0]).toBeCloseTo(103 * 0.99)
    expect(p.threshold).toEqual([99, 102])
    expect(p.interval).toEqual([96, 98])
    expect(p.easy).toEqual([108, 112])
  })
})

describe('a suggested swim week', () => {
  it('builds with a threshold set, in metres, from the swimming alone', () => {
    const today = day('2026-03-04') // week 9: build (a 66-minute race tapers 1 week)
    const w = asWeek(suggestedWeek(CAMPAIGN, goal({ target_seconds: 3800 * 1.05 }), swimmer(today), { today }))
    expect(w.phase).toBe('Build')
    expect(w.baselineMeters).toBe(9000)
    expect(w.sessions.map((s) => s.title)).toEqual(['Long swim', 'Threshold set', 'Easy swim'])
    expect(w.sessions.every((s) => s.meters % 100 === 0)).toBe(true)
    expect(w.sessions[1].detail).toMatch(/^400 m easy, then 10 × 100 m at 1:4\d–1:4\d \/100m with 15 s rest, 200 m easy$/)
    expect(w.sessions[0].detail).toMatch(/in open water if you can/)
    expect(w.paceSource).toBe('target')
    expect(w.notes[0]).toMatch(/^Build: 6% more than the 9000 m a week/)
    expect(w.plannedMeters).toBeCloseTo(9000 * 1.06, -2)
  })

  it('peaks with speed sets towards a short race, in the pool', () => {
    const today = day('2026-04-08') // week 14: peak
    const w = asWeek(suggestedWeek(CAMPAIGN, goal({ distance_meters: 1500, target_seconds: 1500 }), swimmer(today, 12000), { today }))
    expect(w.phase).toBe('Peak')
    expect(w.sessions.map((s) => s.title)).toContain('Speed set')
    expect(w.sessions.find((s) => s.type === 'long')!.detail).not.toMatch(/open water/)
  })

  it('takes paces from the threshold pace without a target, and from nothing else', () => {
    const today = day('2026-03-04') // build: no target, so a 2-week taper by the usual pace
    const efforts = [effort(200, 180, day('2026-02-01')), effort(400, 380, day('2026-02-08'))]
    const swim = goal()
    const w = asWeek(suggestedWeek(CAMPAIGN, swim, swimmer(today), { today, efforts }))
    expect(w.paceSource).toBe('threshold')
    expect(w.sessions[1].detail).toMatch(/1:39–1:42 \/100m/)
    expect(paceSourceText('threshold', swim)).toMatch(/threshold pace/)
    // Running efforts do not give a swim prediction
    const runEffort = { ...effort(5000, 1500, day('2026-02-08')), sport: 'running' }
    const viaCampaign = asWeek(campaignSuggestedWeek({ ...CAMPAIGN, goals: [swim] }, swimmer(today), [runEffort], new Set(), today))
    expect(viaCampaign.paceSource).toBeNull()
    expect(viaCampaign.sessions[1].detail).toMatch(/a hard but even effort/)
  })

  it('ends with a shakeout and the race, and ticks swims off by distance', () => {
    const today = day('2026-04-22') // race week
    const activities = [
      ...swimmer(day('2026-04-20')),
      trainingActivity({ sport: 'swimming', date: '2026-04-21T07:00:00', distance_meters: 1000, moving_seconds: 1200 }),
      trainingActivity({ sport: 'running', date: '2026-04-21T18:00:00', distance_meters: 8000, moving_seconds: 2400 }),
    ]
    const w = asWeek(suggestedWeek(CAMPAIGN, goal({ target_seconds: 4200 }), activities, { today }))
    expect(w.sessions.map((s) => s.type)).toEqual(['shakeout', 'easy', 'race'])
    expect(w.sessions[0].done?.meters).toBe(1000)
    expect(w.doneMeters).toBe(1000)
  })
})

describe('swim schemes and campaign length', () => {
  const today = day('2026-01-05')
  it('follow the distance, within the swimming limits, without a projection', () => {
    const efforts = [effort(200, 180, day('2025-12-20')), effort(400, 380, day('2025-12-27'))]
    const s = suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal({ target_seconds: 4000 }), swimmer(today), { today, efforts, maxHr: 190 })!
    expect(s.searched).toBe(false)
    expect(s.schemes.map((x) => x.label)).toEqual(['Steady', 'Committed', 'Ambitious'])
    expect(s.schemes.every((x) => x.projection === null)).toBe(true)
    expect(s.schemes[1].summary).toMatch(/^\d swims a week, up to 1\d\.?\d* km|^\d swims a week, up to \d{4} m/)
    expect(s.schemes[1].scheme.peak_weekly_meters).toBeLessThanOrEqual(9000 * SWIMMING_PROFILE.limits.balancedHistoryCap + 500)
    expect(withinLimits(s.schemes[1].risk, SWIMMING_PROFILE)).toBe(true)
  })

  it('tunes the length to a dated swim race', () => {
    const length = suggestCampaignLength(goal(), swimmer(day('2025-12-01')), { today: day('2025-12-01') })!
    expect(length.tailored).toBe(true)
    expect(length.suggested.weeks).toBe(12)
    expect(length.choices.every((c) => c.schemes === null)).toBe(true)
  })
})

describe('swim wording for the screens', () => {
  it('names swims, long swims and how they tick off', () => {
    expect([SWIMMING_PROFILE.sessionWord, SWIMMING_PROFILE.longWord, SWIMMING_PROFILE.pastTense]).toEqual(['swim', 'long swim', 'swam'])
    expect(SWIMMING_PROFILE.matchingText).toMatch(/^A swim ticks off a session/)
    expect(RUNNING_PROFILE.matchingText).toBe(MATCHING_TEXT)
  })
  it('writes progress with the unit once', () => {
    expect(progressText(4200, 30000)).toBe('4.2 of ≈ 30 km')
    expect(progressText(0, 30000)).toBe('0 of ≈ 30 km')
    expect(progressText(1200, 9500, SWIMMING_PROFILE)).toBe('1200 of ≈ 9500 m')
    expect(progressText(12000, 14000, SWIMMING_PROFILE)).toBe('12 of ≈ 14 km')
    expect(progressText(9000, 14000, SWIMMING_PROFILE)).toBe('9000 m of ≈ 14 km')
  })
  it('wants best efforts without a target, for running and swimming alike', () => {
    expect(needsEfforts(goal())).toBe(true)
    expect(needsEfforts(goal({ target_seconds: 4000 }))).toBe(false)
    expect(needsEfforts(goal({ sport: 'cycling' }))).toBe(false)
    expect(needsEfforts(null)).toBe(false)
  })
})

describe('a light swimmer: one or two swims of about 1000 m a week', () => {
  /** About 1500 m a week in two swims of 1000 m and 500 m before `until`. */
  function light(until: Date, weeks = 12): TrainingActivity[] {
    const out: TrainingActivity[] = []
    const from = addDays(until, -weeks * 7)
    for (let i = 0; i < weeks * 7; i++) {
      if (i % 7 === 2 || i % 7 === 5) {
        const meters = i % 7 === 2 ? 1000 : 500
        out.push(trainingActivity({ sport: 'swimming', date: iso(addDays(from, i)), distance_meters: meters, moving_seconds: meters * 1.5, load: 20 }))
      }
    }
    return out
  }

  it('starts from what they swim, in swims they can do', () => {
    const today = day('2026-01-07')
    const w = asWeek(suggestedWeek(CAMPAIGN, goal({ distance_meters: 1900 }), light(today), { today }))
    // 1500 m a week now: the shortest week is a 1000 m long swim and an 800 m technique swim
    expect(w.plannedMeters).toBe(1800)
    expect(w.sessions.map((s) => s.meters)).toEqual([1000, 800])
  })

  it('keeps every set within the long swim, with a short warm-up', () => {
    const today = day('2026-03-04') // build
    const w = asWeek(suggestedWeek(CAMPAIGN, goal({ distance_meters: 1900, target_seconds: 1900 * 1.4 }), light(today), { today }))
    const long = w.sessions.find((s) => s.type === 'long')!
    const set = w.sessions.find((s) => s.type === 'tempo')!
    expect(set.detail).toMatch(/^200 m easy, then 6 × 100 m .* 100 m easy$/)
    expect(set.meters).toBeLessThanOrEqual(long.meters)
    expect(long.meters).toBeLessThanOrEqual(1500)
  })

  it('offers schemes that start near their week, not at a floor', () => {
    const today = day('2026-01-05')
    const s = suggestSchemes({ ...CAMPAIGN, goals: [goal({ distance_meters: 1900 })] }, goal({ distance_meters: 1900 }), light(today), { today })!
    for (const x of s.schemes) expect(x.weeks[0].meters).toBeLessThan(2500)
  })
})

describe('threshold pace from rest-heavy pool efforts', () => {
  const today = day('2026-02-01')
  it('is never more than 8 s/100 m behind the 400 m pace', () => {
    // 200 m in 4:20 and 400 m in 9:36 (2:24 /100m): the formula says 2:38
    expect(thresholdPace([effort(200, 260, day('2026-01-10')), effort(400, 576, day('2026-01-20'))], today)).toBe(152)
    // Within the 8 s the formula stands: 2:16 against a 400 m pace of 2:12
    expect(thresholdPace([effort(200, 256, day('2026-01-10')), effort(400, 528, day('2026-01-20'))], today)).toBe(136)
  })
})
