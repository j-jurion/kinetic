import { describe, expect, it } from 'vitest'
import { suggestSchemes } from '../src/campaignSchemes'
import { projectFinish } from '../src/fitnessProjection'
import {
  fitExponent,
  methodAvailability,
  PERSONAL_EXPONENT_RANGE,
  pickMethod,
  PREDICTION_METHODS,
  recentTraining,
  tandaPace,
  vdot,
  vdotTime,
} from '../src/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '../src/predictionMethods'
import { addDays, dayKey } from '../src/training'
import type { Goal, TrainingActivity } from '../src/types'
import { bestEffort, trainingActivity } from './factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const iso = (d: Date) => `${dayKey(d)}T08:00:00`
const TODAY = day('2026-06-01')

/**
 * A runner who runs `km` a day on `perWeek` days of every week at 5:30 /km for `weeks` weeks
 * before TODAY, with a 5 km effort every week and a 10 km and half marathon every 4 weeks,
 * all on Riegel's curve with `exponent`.
 */
function runner(weeks: number, perWeek: number, km: number, exponent = 1.09) {
  const activities: TrainingActivity[] = []
  const efforts = []
  for (let w = weeks; w >= 1; w--) {
    for (let d = 0; d < perWeek; d++) {
      const date = addDays(TODAY, -w * 7 + d + 1)
      activities.push(trainingActivity({ date: iso(date), distance_meters: km * 1000, moving_seconds: km * 330, load: km * 6 }))
    }
    const date = addDays(TODAY, -w * 7)
    efforts.push(bestEffort({ date: iso(date), distance_meters: 5000, duration_seconds: 1200 }))
    if (w % 4 === 0) {
      efforts.push(bestEffort({ date: iso(date), distance_meters: 10000, duration_seconds: 1200 * 2 ** exponent }))
      efforts.push(bestEffort({ date: iso(date), distance_meters: 21097.5, duration_seconds: 1200 * (21097.5 / 5000) ** exponent }))
    }
  }
  return { activities, efforts }
}

function makeGoal(fields: Partial<Goal>): Goal {
  return {
    id: 1,
    campaign_id: 1,
    campaign_name: null,
    kind: 'race',
    name: 'City Marathon',
    sport: 'running',
    distance_meters: 42195,
    target_seconds: null,
    date: null,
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

const byMethod = (list: MethodAvailability[], m: PredictionMethod) => list.find((x) => x.method === m)!

describe('VDOT', () => {
  it("matches Daniels' tables", () => {
    // A 20:00 5 km is VDOT 49.8; 40:00 10 km about 51.9
    expect(vdot(5000, 1200)).toBeCloseTo(49.8, 1)
    expect(vdot(10000, 2400)).toBeCloseTo(51.9, 0)
  })

  it('inverts to the race time', () => {
    expect(vdotTime(vdot(5000, 1200), 5000)).toBeCloseTo(1200, 0)
    // VDOT 50 runs a marathon in about 3:10
    expect(vdotTime(50, 42195) / 60).toBeGreaterThan(185)
    expect(vdotTime(50, 42195) / 60).toBeLessThan(195)
  })
})

describe('personal exponent', () => {
  it('recovers the exponent of consistent efforts', () => {
    const efforts = [5000, 10000, 21097.5].map((d) => ({ distance_meters: d, duration_seconds: 1200 * (d / 5000) ** 1.09 }))
    expect(fitExponent(efforts)).toBeCloseTo(1.09, 5)
  })

  it('needs two distances far enough apart, and clamps odd slopes', () => {
    expect(fitExponent([{ distance_meters: 5000, duration_seconds: 1200 }])).toBeNull()
    expect(fitExponent([{ distance_meters: 5000, duration_seconds: 1200 }, { distance_meters: 6000, duration_seconds: 1460 }])).toBeNull()
    expect(fitExponent([{ distance_meters: 5000, duration_seconds: 1200 }, { distance_meters: 21097.5, duration_seconds: 9000 }])).toBe(
      PERSONAL_EXPONENT_RANGE[1],
    )
  })
})

describe('Tanda', () => {
  it('predicts faster with more volume', () => {
    expect(tandaPace(80, 330)).toBeLessThan(tandaPace(40, 330))
    // 60 km a week at 5:30 /km: about 5:00 /km, a 3:31 marathon
    expect(tandaPace(60, 330)).toBeCloseTo(300.5, 0)
  })

  it('averages the last 8 weeks', () => {
    const t = recentTraining(runner(8, 4, 10).activities, TODAY)
    expect(t.weeklyMeters).toBeCloseTo(40000)
    expect(t.activeWeeks).toBe(8)
    expect(t.pace).toBeCloseTo(330)
  })
})

describe('method availability', () => {
  it('offers the three methods, defaulting to the first one that can predict', () => {
    expect(PREDICTION_METHODS).toEqual(['personal', 'vdot', 'volume'])
    const only5k = [bestEffort({ date: iso(addDays(TODAY, -10)), distance_meters: 5000, duration_seconds: 1200 })]
    const list = methodAvailability({ sport: 'running', distance_meters: 21097.5 }, [], only5k, TODAY)
    expect(pickMethod(list, null)).toBe('personal')
    expect(pickMethod(list, 'vdot')).toBe('vdot')
    expect(pickMethod(list, 'volume')).toBe('personal')
    expect(pickMethod(methodAvailability({ sport: 'running', distance_meters: 21097.5 }, [], [], TODAY), null)).toBe('vdot')
  })

  const marathon = { sport: 'running', distance_meters: 42195 }
  const half = { sport: 'running', distance_meters: 21097.5 }

  it('lists every method, with a reason when it is locked', () => {
    const list = methodAvailability(half, [], [], TODAY)
    expect(list.map((m) => m.method)).toEqual(PREDICTION_METHODS)
    for (const m of list) {
      expect(m.available).toBe(false)
      if (!m.available) expect(m.reason).toBeTruthy()
    }
  })

  it('fits the personal exponent on two distances, else uses 1.06', () => {
    const only5k = [bestEffort({ date: iso(addDays(TODAY, -10)), distance_meters: 5000, duration_seconds: 1200 })]
    const list = methodAvailability(half, [], only5k, TODAY)
    expect(byMethod(list, 'vdot').available).toBe(true)
    const fallback = byMethod(list, 'personal')
    expect(fallback.available && fallback.detail).toContain('1.06 for now')
    expect(byMethod(methodAvailability(half, [], [], TODAY), 'personal').available).toBe(false)
    const { activities, efforts } = runner(12, 4, 10)
    const personal = byMethod(methodAvailability(half, activities, efforts, TODAY), 'personal')
    expect(personal.available && personal.detail).toContain('1.090')
  })

  it('ignores trail efforts for a road race and efforts over a year old', () => {
    const trail = [bestEffort({ sport: 'trail_running', date: iso(addDays(TODAY, -10)), distance_meters: 5000, duration_seconds: 1500 })]
    expect(byMethod(methodAvailability(half, [], trail, TODAY), 'vdot').available).toBe(false)
    expect(byMethod(methodAvailability({ ...half, sport: 'trail_running' }, [], trail, TODAY), 'vdot').available).toBe(true)
    const old = [bestEffort({ date: '2024-01-01T08:00:00', distance_meters: 5000, duration_seconds: 1200 })]
    expect(byMethod(methodAvailability(half, [], old, TODAY), 'vdot').available).toBe(false)
  })

  it('only predicts a marathon from training volume, with steady running', () => {
    const steady = runner(12, 4, 10)
    expect(byMethod(methodAvailability(half, steady.activities, steady.efforts, TODAY), 'volume').available).toBe(false)
    expect(byMethod(methodAvailability(marathon, steady.activities, steady.efforts, TODAY), 'volume').available).toBe(true)
    // Too few weeks, or too little a week
    expect(byMethod(methodAvailability(marathon, runner(4, 4, 10).activities, [], TODAY), 'volume').available).toBe(false)
    expect(byMethod(methodAvailability(marathon, runner(12, 2, 5).activities, [], TODAY), 'volume').available).toBe(false)
  })
})

describe('projections by method', () => {
  const { activities, efforts } = runner(30, 4, 10)
  const raceDay = addDays(TODAY, 12 * 7)
  const half = { kind: 'race' as const, sport: 'running', distance_meters: 21097.5 }
  const marathon = { ...half, distance_meters: 42195 }
  const project = (goal: typeof half, method: PredictionMethod, planned?: number[]) =>
    projectFinish(goal, activities, efforts, raceDay, { today: TODAY, method, plannedWeeklyMeters: planned })

  it('projects with each method and says which', () => {
    for (const method of ['riegel', 'personal', 'vdot'] as const) {
      const p = project(half, method)!
      expect(p.method).toBe(method)
      expect(p.seconds).toBeGreaterThan(5000)
      expect(p.seconds).toBeLessThan(7500)
    }
  })

  it('uses the personal exponent: a runner who slows down more gets a slower half than with 1.06', () => {
    expect(project(half, 'personal')!.seconds).toBeGreaterThan(project(half, 'riegel')!.seconds)
  })

  it('projects Personal Riegel with 1.06 when the exponent cannot be fitted', () => {
    const only5k = efforts.filter((e) => e.distance_meters === 5000)
    const personal = projectFinish(half, activities, only5k, raceDay, { today: TODAY, method: 'personal' })!
    const plain = projectFinish(half, activities, only5k, raceDay, { today: TODAY, method: 'riegel' })!
    expect(personal.seconds).toBeCloseTo(plain.seconds, 6)
  })

  it('projects the marathon from the planned volume with Tanda, with no source effort', () => {
    const low = project(marathon, 'volume', [40000])!
    const high = project(marathon, 'volume', [70000])!
    expect(low.source).toBeNull()
    expect(high.seconds).toBeLessThan(low.seconds)
    // 40 km a week at 5:30 /km: Tanda's 17.1 + 140·e^(−0.212) + 181.5 s/km
    expect(low.seconds).toBeCloseTo(tandaPace(40, 330) * 42.195, -1)
  })

  it('makes every scheme follow the method', () => {
    const goal: Goal = makeGoal({ sport: 'running', distance_meters: 42195, date: dayKey(raceDay), target_seconds: 3.5 * 3600 })
    const campaign = { start_date: dayKey(addDays(TODAY, -14)), end_date: dayKey(raceDay), goals: [goal] }
    const riegel = suggestSchemes(campaign, goal, activities, { efforts, today: TODAY })!
    const volume = suggestSchemes(campaign, goal, activities, { efforts, today: TODAY, method: 'volume' })!
    expect(riegel.schemes.every((s) => s.projection?.method === 'riegel')).toBe(true)
    expect(volume.schemes.every((s) => s.projection?.method === 'volume')).toBe(true)
    // More volume, a faster marathon
    const balanced = volume.schemes.find((s) => s.scheme.key === 'balanced')!
    const margin = volume.schemes.find((s) => s.scheme.key === 'with_margin')!
    expect(margin.projection!.seconds).toBeLessThan(balanced.projection!.seconds)
  })
})
