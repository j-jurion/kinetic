import { describe, expect, it } from 'vitest'
import { suggestSchemes } from '../../src/goals/campaignSchemes'
import { projectFinish } from '../../src/goals/fitnessProjection'
import { predictionChoice, setPredictionChoice, setTandaEffect, subscribePredictionChoice, tandaEffect } from '../../src/goals/predictionChoice'
import {
  fitExponent,
  methodAvailability,
  methodFor,
  personalExponent,
  predictionHistory,
  predictRaceTimes,
  predictToday,
  raceExponent,
  PERSONAL_EXPONENT_RANGE,
  pickMethod,
  PREDICTION_METHODS,
  recentTraining,
  MAX_TANDA_CHANGE,
  tandaFactor,
  tandaPace,
  vdot,
  vdotTime,
} from '../../src/goals/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '../../src/goals/predictionMethods'
import { addDays, dayKey } from '../../src/training/training'
import type { Goal, TrainingActivity } from '../../src/core/types'
import { bestEffort, trainingActivity } from '../factories'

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
    for (const method of ['personal', 'vdot'] as const) {
      const p = project(half, method)!
      expect(p.method).toBe(method)
      expect(p.seconds).toBeGreaterThan(5000)
      expect(p.seconds).toBeLessThan(7500)
    }
  })

  it('uses the personal exponent, or 1.06 when it cannot be fitted', () => {
    const exponent = personalExponent(half, efforts, TODAY)
    expect(exponent).toBeGreaterThan(1.07)
    const p = predictToday(half, efforts, TODAY, activities, undefined, 'personal')!
    expect(p.exponent).toBeCloseTo(exponent + raceExponent(p.source!.distance_meters, half.distance_meters, p.weeklyMeters) - 1.06, 6)
    const only5k = efforts.filter((e) => e.distance_meters === 5000)
    const plain = predictToday(half, only5k, TODAY, activities, undefined, 'personal')!
    expect(plain.exponent).toBeCloseTo(raceExponent(5000, half.distance_meters, plain.weeklyMeters), 6)
    // The default projection is Personal Riegel
    expect(projectFinish(half, activities, efforts, raceDay, { today: TODAY })!.method).toBe('personal')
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
    const personal = suggestSchemes(campaign, goal, activities, { efforts, today: TODAY })!
    const volume = suggestSchemes(campaign, goal, activities, { efforts, today: TODAY, method: 'volume' })!
    expect(personal.schemes.every((s) => s.projection?.method === 'personal')).toBe(true)
    expect(volume.schemes.every((s) => s.projection?.method === 'volume')).toBe(true)
    // More volume, a faster marathon
    const balanced = volume.schemes.find((s) => s.scheme.key === 'balanced')!
    const margin = volume.schemes.find((s) => s.scheme.key === 'with_margin')!
    expect(margin.projection!.seconds).toBeLessThan(balanced.projection!.seconds)
  })
})

describe('predictions today by method', () => {
  const { activities, efforts } = runner(30, 4, 10)
  const marathon = { kind: 'race' as const, sport: 'running', distance_meters: 42195 }

  it('predicts a goal by each method, and says which', () => {
    const personal = predictToday(marathon, efforts, TODAY, activities, undefined, 'personal')!
    const byVdot = predictToday(marathon, efforts, TODAY, activities, undefined, 'vdot')!
    const volume = predictToday(marathon, efforts, TODAY, activities, undefined, 'volume')!
    expect([personal.method, byVdot.method, volume.method]).toEqual(['personal', 'vdot', 'volume'])
    expect(personal.seconds).not.toBeCloseTo(byVdot.seconds, 0)
    expect(volume.source).toBeNull()
    expect(volume.weeklyMeters).toBeCloseTo(40000)
    expect(volume.seconds).toBeCloseTo(tandaPace(40, 330) * 42.195, -1)
    // Without the training there is nothing for the volume method
    expect(predictToday(marathon, efforts, TODAY, undefined, undefined, 'volume')).toBeNull()
  })

  it('picks the runner’s choice when it can predict the goal, else the first that can', () => {
    expect(methodFor(marathon, activities, efforts, 'vdot', TODAY)).toBe('vdot')
    expect(methodFor(marathon, activities, efforts, null, TODAY)).toBe('personal')
    expect(methodFor({ ...marathon, distance_meters: 10000 }, activities, efforts, 'volume', TODAY)).toBe('personal')
  })

  it('predicts the race distances for Best Efforts, only the marathon by volume', () => {
    const races = predictRaceTimes('personal', 'running', efforts, activities, TODAY)
    expect(races.map((r) => r.target)).toEqual([5000, 10000, 21097.5, 42195])
    expect(races[0].record?.distance_meters).toBe(5000)
    expect(races[3].record).toBeNull()
    expect(races[0].prediction.seconds).toBeLessThan(races[1].prediction.seconds)
    expect(predictRaceTimes('volume', 'running', efforts, activities, TODAY).map((r) => r.target)).toEqual([42195])
  })

  it('predicts a distance at the end of each week of the last year, as it was known then', () => {
    const points = predictionHistory('vdot', 'running', 10000, efforts, activities, TODAY)
    expect(points.length).toBeGreaterThan(20)
    expect(points.length).toBeLessThanOrEqual(52)
    expect(dayKey(points[points.length - 1].day)).toBe(dayKey(TODAY))
    expect(points.every((p) => p.method === 'vdot')).toBe(true)
    // Before the first effort there is nothing to predict from
    expect(points[0].day.getTime()).toBeGreaterThanOrEqual(addDays(TODAY, -30 * 7).getTime())
  })
})

describe('prediction choice', () => {
  it('is shared and tells its listeners', () => {
    const seen: (PredictionMethod | null)[] = []
    const stop = subscribePredictionChoice(() => seen.push(predictionChoice()))
    setPredictionChoice('vdot')
    setPredictionChoice('vdot')
    setPredictionChoice('volume')
    stop()
    setPredictionChoice('personal')
    expect(seen).toEqual(['vdot', 'volume'])
    expect(predictionChoice()).toBe('personal')
  })
})

describe("Tanda's effect", () => {
  const { activities, efforts } = runner(30, 4, 10)
  const volume = (weekly: number, before: number) => ({ weekly, pace: 330, weeklyBefore: () => before })

  it('speeds up a time on more running than before the effort, slows it on less, a share of it for a shorter race', () => {
    const effort = { date: '2026-05-01T08:00:00' }
    const more = tandaFactor(volume(60000, 40000), effort, 42195)
    expect(more).toBeCloseTo(tandaPace(60, 330) / tandaPace(40, 330), 6)
    expect(more).toBeLessThan(1)
    expect(tandaFactor(volume(40000, 60000), effort, 42195)).toBeGreaterThan(1)
    expect(tandaFactor(volume(40000, 40000), effort, 42195)).toBe(1)
    expect(tandaFactor(volume(60000, 40000), effort, 10000)).toBeCloseTo(more ** (10000 / 42195), 6)
    // From nothing to a lot stays within the limit
    expect(tandaFactor(volume(150000, 0), effort, 42195)).toBe(1 - MAX_TANDA_CHANGE)
    // Running before the effort not known: the time stays
    expect(tandaFactor({ weekly: 60000, pace: 330, weeklyBefore: () => null }, effort, 42195)).toBe(1)
  })

  it('changes nothing for a runner whose running stayed the same', () => {
    const marathon = { kind: 'race' as const, sport: 'running', distance_meters: 42195 }
    const off = predictToday(marathon, efforts, TODAY, activities, undefined, 'vdot')!
    const on = predictToday(marathon, efforts, TODAY, activities, undefined, 'vdot', true)!
    expect(on.seconds).toBeCloseTo(off.seconds, 0)
  })

  it('makes more planned running count for more, also from an effort at the race distance', () => {
    // A runner with a steady year behind every effort, so the running before each is known
    const steady = runner(62, 4, 10)
    const marathon = { kind: 'race' as const, sport: 'running', distance_meters: 42195 }
    const raceDay = addDays(TODAY, 16 * 7)
    const fromMarathon = [...steady.efforts, bestEffort({ date: iso(addDays(TODAY, -60)), distance_meters: 42195, duration_seconds: 3.3 * 3600 })]
    const gap = (efforts: typeof steady.efforts, tanda: boolean) => {
      const at = (km: number) => projectFinish(marathon, steady.activities, efforts, raceDay, { today: TODAY, method: 'personal', tanda, plannedWeeklyMeters: [km * 1000] })!.seconds
      return at(40) - at(60)
    }
    expect(gap(steady.efforts, true)).toBeGreaterThan(gap(steady.efforts, false) + 60)
    expect(gap(fromMarathon, true)).toBeGreaterThan(gap(fromMarathon, false) + 120)
  })

  it('is one setting for every prediction, off until switched on', () => {
    expect(tandaEffect()).toBe(false)
    let calls = 0
    const stop = subscribePredictionChoice(() => calls++)
    setTandaEffect(true)
    setTandaEffect(true)
    expect(tandaEffect()).toBe(true)
    setTandaEffect(false)
    stop()
    expect(calls).toBe(2)
  })
})
