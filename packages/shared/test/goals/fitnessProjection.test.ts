import { describe, expect, it } from 'vitest'
import {
  backtest,
  calibrate,
  DEFAULT_GAIN,
  DEFAULT_LOAD_PER_KM,
  DEFAULT_SPREAD,
  fitnessBenefit,
  fitnessFactor,
  MAX_CHANGE,
  hrAdjustedSeconds,
  MIN_POINTS,
  MIN_SPREAD,
  normalCdf,
  performanceHistory,
  projectFinish,
  projectFitness,
  projectionSpread,
  projectionVerdict,
  recentLoads,
  targetChance,
} from '../../src/goals/fitnessProjection'
import type { PerformancePoint } from '../../src/goals/fitnessProjection'
import { addDays, dayKey } from '../../src/training/training'
import type { BestEffortRow, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const iso = (d: Date) => `${dayKey(d)}T08:00:00`

function effort(date: Date, meters: number, seconds: number, sport = 'running'): BestEffortRow {
  return {
    id: 0,
    activity_id: 0,
    sport,
    distance_meters: meters,
    duration_seconds: seconds,
    date: iso(date),
    year: date.getFullYear(),
    activity_name: 'Run',
    kind: 'training',
    is_race: false,
    elevation_gain_meters: null,
    parent_sport: null,
  }
}

const MAX_HR = 190

/**
 * A runner who runs every day for `days` days with a daily load from `loadOn`, always at heart
 * rate 150, and whose speed follows their fitness exactly: × exp(gain × benefit(ctl)) on the
 * morning of the run. One 5 km effort a week, just as fast.
 */
function runner(start: Date, days: number, loadOn: (i: number) => number, gain: number, base = 1500) {
  const loads = Array.from({ length: days }, (_, i) => loadOn(i))
  // Fitness on each morning, as fitnessSeries works it out
  const mornings: number[] = []
  let ctl = 0
  for (const load of loads) {
    mornings.push(ctl)
    ctl += (load - ctl) / 42
  }
  const activities: TrainingActivity[] = []
  const efforts: BestEffortRow[] = []
  loads.forEach((load, i) => {
    const seconds5k = base * Math.exp(-gain * fitnessBenefit(mornings[i]))
    const speed = 5000 / seconds5k
    const meters = Math.max(5000, (load / DEFAULT_LOAD_PER_KM) * 1000)
    activities.push(
      trainingActivity({
        date: iso(addDays(start, i)),
        load,
        distance_meters: meters,
        moving_seconds: meters / speed,
        avg_speed_ms: speed,
        avg_heart_rate: 150,
      }),
    )
    if (i % 7 === 6) efforts.push(effort(addDays(start, i), 5000, seconds5k))
  })
  return { activities, efforts, today: addDays(start, days - 1) }
}

/** Load that swings between `low` and `high` over a period of `period` days. */
const swing = (low: number, high: number, period = 180) => (i: number) =>
  low + ((high - low) * (1 - Math.cos((2 * Math.PI * i) / period))) / 2

describe('fitnessBenefit', () => {
  it('rises with fitness, by less and less', () => {
    expect(fitnessBenefit(0)).toBe(0)
    expect(fitnessBenefit(-5)).toBe(0)
    const a = fitnessBenefit(30) - fitnessBenefit(0)
    const b = fitnessBenefit(60) - fitnessBenefit(30)
    const c = fitnessBenefit(90) - fitnessBenefit(60)
    expect(a).toBeGreaterThan(b)
    expect(b).toBeGreaterThan(c)
    expect(c).toBeGreaterThan(0)
  })
})

describe('fitnessFactor', () => {
  it('makes a time faster as fitness rises and slower as it drops', () => {
    expect(fitnessFactor(DEFAULT_GAIN, 30, 60)).toBeLessThan(1)
    expect(fitnessFactor(DEFAULT_GAIN, 60, 30)).toBeGreaterThan(1)
    expect(fitnessFactor(DEFAULT_GAIN, 40, 40)).toBe(1)
  })

  it('the default gain is about 5% from fitness 30 to 60', () => {
    expect(1 - fitnessFactor(DEFAULT_GAIN, 30, 60)).toBeCloseTo(0.05, 2)
  })

  it('never changes a time by more than MAX_CHANGE', () => {
    expect(fitnessFactor(0.1, 0, 200)).toBe(1 - MAX_CHANGE)
    expect(fitnessFactor(0.1, 200, 0)).toBe(1 + MAX_CHANGE)
  })
})

describe('hrAdjustedSeconds', () => {
  const run = (fields: Partial<TrainingActivity>) =>
    trainingActivity({ distance_meters: 10000, moving_seconds: 3000, avg_heart_rate: 155, ...fields })

  it('is the time per 10 km times the share of the heart-rate reserve', () => {
    // 10 km in 3000 s at (155 − 50) / (190 − 50) = 75% of the reserve
    expect(hrAdjustedSeconds(run({}), MAX_HR)).toBeCloseTo(2250)
  })

  it('counts the same speed at a lower heart rate as fitter, and prefers the grade-adjusted speed', () => {
    expect(hrAdjustedSeconds(run({ avg_heart_rate: 140 }), MAX_HR)!).toBeLessThan(hrAdjustedSeconds(run({}), MAX_HR)!)
    expect(hrAdjustedSeconds(run({ grade_adjusted_speed: 4 }), MAX_HR)).toBeCloseTo((10000 / 4) * 0.75)
  })

  it('leaves out short or very easy runs, runs without heart rate and other sports', () => {
    expect(hrAdjustedSeconds(run({ distance_meters: 2000 }), MAX_HR)).toBeNull()
    expect(hrAdjustedSeconds(run({ avg_heart_rate: 110 }), MAX_HR)).toBeNull()
    expect(hrAdjustedSeconds(run({ avg_heart_rate: null }), MAX_HR)).toBeNull()
    expect(hrAdjustedSeconds(run({ sport: 'cycling' }), MAX_HR)).toBeNull()
  })
})

describe('performanceHistory', () => {
  it('pairs every week with the fitness of its runs, once fitness has built up', () => {
    const start = day('2025-01-01')
    const { activities, today } = runner(start, 200, () => 50, DEFAULT_GAIN)
    const points = performanceHistory(activities, MAX_HR, today)
    expect(points.length).toBeGreaterThan(10)
    expect(points[0].day.getTime()).toBeGreaterThanOrEqual(addDays(start, 56).getTime())
    for (let i = 1; i < points.length; i++) {
      expect(points[i].ctl).toBeGreaterThanOrEqual(points[i - 1].ctl)
      expect(points[i].seconds).toBeLessThanOrEqual(points[i - 1].seconds)
    }
  })

  it('is empty without activities or a maximum heart rate', () => {
    expect(performanceHistory([], MAX_HR, day('2026-01-01'))).toEqual([])
    const { activities, today } = runner(day('2025-01-01'), 200, () => 50, DEFAULT_GAIN)
    expect(performanceHistory(activities, null, today)).toEqual([])
  })
})

describe('calibrate', () => {
  const point = (i: number, ctl: number, seconds: number): PerformancePoint => ({ day: addDays(day('2025-01-01'), i * 7), ctl, seconds })

  it('uses the default with too few points', () => {
    const c = calibrate([point(0, 30, 3000), point(1, 60, 2800)])
    expect(c).toMatchObject({ gain: DEFAULT_GAIN, personalGain: null, personalError: null, source: 'default' })
  })

  it('learns the gain of a runner whose speed follows fitness, from their efforts', () => {
    const { activities, today } = runner(day('2023-01-01'), 900, swing(20, 90), 0.005)
    const c = calibrate(performanceHistory(activities, MAX_HR, today))
    expect(c.personalGain).toBeCloseTo(0.005, 3)
    expect(c.source).toBe('personal')
  })

  it('leans on the default when the speed is noisy', () => {
    // The same spread in fitness, but speed all over the place
    const noisy = Array.from({ length: 60 }, (_, i) => point(i, 10 + (i % 60), 3000 * (1 + (((i * 7919) % 13) - 6) / 30)))
    const c = calibrate(noisy)
    expect(c.personalError!).toBeGreaterThan(0.001)
    expect(c.source).not.toBe('personal')
  })

  it('learns the gain from a history with a wide spread in fitness', () => {
    const gain = 0.005
    const points = Array.from({ length: 150 }, (_, i) => {
      const ctl = 10 + 70 * ((i * 37) % 150) / 150
      return point(i, ctl, 3000 * Math.exp(-gain * fitnessBenefit(ctl)))
    })
    const c = calibrate(points)
    expect(c.personalGain).toBeCloseTo(gain, 5)
    expect(c.source).toBe('personal')
    expect(c.gain).toBeGreaterThan(DEFAULT_GAIN)
    expect(c.gain).toBeLessThan(gain)
  })

  it('leans on the default when fitness hardly varied', () => {
    const points = Array.from({ length: MIN_POINTS + 4 }, (_, i) => point(i, 40 + (i % 2), 3000 - (i % 2) * 3 + (i % 3) * 20))
    const c = calibrate(points)
    expect(c.source).toBe('default')
    expect(c.gain).toBeCloseTo(DEFAULT_GAIN, 3)
  })

  it('never learns that fitness makes slower', () => {
    const points = Array.from({ length: 100 }, (_, i) => {
      const ctl = 10 + (i % 70)
      return point(i, ctl, 2500 + ctl * 10 + (i % 5) * 5)
    })
    const c = calibrate(points)
    expect(c.personalGain).toBeLessThan(0)
    expect(c.gain).toBeGreaterThanOrEqual(0)
    expect(c.gain).toBeLessThan(DEFAULT_GAIN)
  })
})

describe('backtest', () => {
  it('projects a runner whose speed follows fitness better than assuming no change', () => {
    const { activities, today } = runner(day('2023-01-01'), 900, swing(20, 90), 0.005)
    const test = backtest(performanceHistory(activities, MAX_HR, today))
    expect(test.samples).toBeGreaterThan(50)
    expect(test.error!).toBeLessThan(test.baselineError! / 3)
    expect(test.error!).toBeLessThan(0.02)
  })

  it('has no error without samples', () => {
    expect(backtest([])).toEqual({ horizonWeeks: 12, samples: 0, error: null, baselineError: null, bias: null })
  })
})

describe('projectionSpread', () => {
  it('uses the default without a back-test, wider further ahead', () => {
    expect(projectionSpread(null, 12)).toBeCloseTo(DEFAULT_SPREAD)
    expect(projectionSpread(null, 24)).toBeGreaterThan(projectionSpread(null, 12))
  })

  it("uses the back-test's error once it has enough samples, never below the minimum", () => {
    expect(projectionSpread({ samples: 40, error: 0.02, horizonWeeks: 12 }, 12)).toBeCloseTo(0.02)
    expect(projectionSpread({ samples: 3, error: 0.02, horizonWeeks: 12 }, 12)).toBeCloseTo(DEFAULT_SPREAD)
    expect(projectionSpread({ samples: 40, error: 0.001, horizonWeeks: 12 }, 12)).toBe(MIN_SPREAD)
  })
})

describe('recentLoads and projectFitness', () => {
  it('takes the load per km of recent runs and the weekly load of other sports', () => {
    const today = day('2026-03-01')
    const activities = [
      trainingActivity({ date: iso(addDays(today, -3)), load: 80, distance_meters: 10000 }),
      trainingActivity({ date: iso(addDays(today, -5)), sport: 'cycling', load: 120, distance_meters: 40000 }),
      trainingActivity({ date: iso(addDays(today, -60)), load: 500, distance_meters: 10000 }),
    ]
    expect(recentLoads(activities, today)).toEqual({ perKm: 8, otherWeekly: 30 })
    expect(recentLoads([], today)).toEqual({ perKm: DEFAULT_LOAD_PER_KM, otherWeekly: 0 })
  })

  it('moves fitness toward the planned load', () => {
    // 70 km a week at 6 per km is 60 a day
    expect(projectFitness(30, [70000], 6, 0, 84)).toBeGreaterThan(50)
    expect(projectFitness(30, [70000], 6, 0, 84)).toBeLessThan(60)
    expect(projectFitness(60, [0], 6, 0, 42)).toBeLessThan(25)
    expect(projectFitness(40, [70000], 6, 0, 0)).toBe(40)
  })
})

describe('projectFinish', () => {
  const goal = { kind: 'race' as const, sport: 'running', distance_meters: 21097.5 }
  const steady = runner(day('2025-06-01'), 400, () => 40, 0.004)
  const raceDay = addDays(steady.today, 12 * 7)

  it('projects about today with the same training, faster with more and slower with less', () => {
    const recent = steady.activities.slice(-28).reduce((s, a) => s + (a.distance_meters ?? 0), 0) / 4
    const same = projectFinish(goal, steady.activities, steady.efforts, raceDay, { today: steady.today })!
    const more = projectFinish(goal, steady.activities, steady.efforts, raceDay, { today: steady.today, plannedWeeklyMeters: [recent * 1.5] })!
    const less = projectFinish(goal, steady.activities, steady.efforts, raceDay, { today: steady.today, plannedWeeklyMeters: [recent * 0.5] })!
    expect(same.seconds / same.todaySeconds).toBeCloseTo(1, 2)
    expect(more.seconds).toBeLessThan(same.seconds)
    expect(less.seconds).toBeGreaterThan(same.seconds)
    expect(more.ctlRace).toBeGreaterThan(same.ctlRace)
    expect(more.weeks).toBe(12)
  })

  it('puts a range around the projection, wider further ahead', () => {
    // Without a back-test with samples, the default spread
    const options = { today: steady.today, calibration: calibrate([]), backtest: backtest([]) }
    const near = projectFinish(goal, steady.activities, steady.efforts, addDays(steady.today, 14), options)!
    const far = projectFinish(goal, steady.activities, steady.efforts, addDays(steady.today, 26 * 7), options)!
    for (const p of [near, far]) {
      expect(p.low).toBeLessThan(p.seconds)
      expect(p.high).toBeGreaterThan(p.seconds)
    }
    expect(far.high / far.low).toBeGreaterThan(near.high / near.low)
  })

  it('reuses a calibration and back-test given to it', () => {
    const calibration = { gain: 0, personalGain: null, personalError: null, weight: 0, points: 0, source: 'default' as const }
    const test = { horizonWeeks: 12, samples: 0, error: null, baselineError: null, bias: null }
    const p = projectFinish(goal, steady.activities, steady.efforts, raceDay, {
      today: steady.today,
      plannedWeeklyMeters: [200000],
      calibration,
      backtest: test,
    })!
    expect(p.fitnessFactor).toBe(1)
    expect(p.calibration).toBe(calibration)
  })

  it('learns the gain from the history when the maximum heart rate is known', () => {
    const swinging = runner(day('2023-06-01'), 900, swing(20, 90), 0.005)
    const race = addDays(swinging.today, 84)
    expect(projectFinish(goal, swinging.activities, swinging.efforts, race, { today: swinging.today })!.calibration.source).toBe('default')
    const learned = projectFinish(goal, swinging.activities, swinging.efforts, race, { today: swinging.today, maxHr: MAX_HR })!
    expect(learned.calibration.source).toBe('personal')
    expect(learned.backtest.samples).toBeGreaterThan(50)
  })

  it('is null without efforts or for a goal it cannot predict', () => {
    expect(projectFinish(goal, steady.activities, [], raceDay, { today: steady.today })).toBeNull()
    expect(projectFinish({ ...goal, sport: 'cycling' }, steady.activities, steady.efforts, raceDay, { today: steady.today })).toBeNull()
  })
})

describe('normalCdf and targetChance', () => {
  it('is the standard normal distribution', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6)
    expect(normalCdf(1.2816)).toBeCloseTo(0.9, 3)
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3)
  })

  it('is the chance of finishing within the target', () => {
    const p = { seconds: 5000, spread: 0.03 }
    expect(targetChance(p, 5000)).toBeCloseTo(0.5)
    expect(targetChance(p, 5000 * Math.exp(0.03))).toBeCloseTo(0.841, 2)
    expect(targetChance(p, 4500)).toBeLessThan(0.01)
  })
})

describe('projectionVerdict', () => {
  const p = { seconds: 5000, spread: 0.03 }
  it('is on track from a 75% chance and unlikely below 35%', () => {
    expect(projectionVerdict(p, 5200)).toBe('on_track')
    expect(projectionVerdict(p, 5000)).toBe('stretch')
    expect(projectionVerdict(p, 4900)).toBe('unlikely')
  })
})
