// A goal's finish time projected to race day from fitness (CTL), shared by the web and mobile
// apps. The finish time starts from the recent best efforts, like the prediction today; how
// much faster it gets as fitness rises is learned from the account's own history.
//
// Best efforts are a poor record of how speed follows fitness: most come from easy runs, so
// whether a few weeks held a hard run says more about them than fitness does. Heart rate says
// how hard every run was, so every run counts: its speed (grade-adjusted on hills) for the
// share of the heart-rate reserve it took. Every week, the typical such speed of the weeks
// before is set next to the fitness then. A runner with little or noisy history leans on a
// default. Replaying the history ("back-testing") measures how far off projections were,
// which sets the range.
//
// Nothing is stored: everything follows from the activities, best efforts and maximum heart rate.

import { parseDate } from '../format/format'
import { canPredict, predictFrom, PREDICTION_WINDOW_WEEKS, SOURCE_WEEKS, sourceSports, weeklyRunning } from './predictionMethods'
import { DEFAULT_GAIN, fitnessBenefit, fitnessFactor } from './fitnessGain'
import { personalExponent, predictVdot, recentTraining, tandaSeconds, volumeCorrection, VOLUME_WEEKS } from './predictionMethods'
import type { PredictionMethod } from './predictionMethods'

export { DEFAULT_GAIN, FITNESS_SATURATION, fitnessBenefit, fitnessFactor, MAX_CHANGE } from './fitnessGain'
import { addDays, dayKey, FITNESS_DAYS, fitnessSeries, speedOf, startOfDay, topLevel } from '../training/training'
import type { BestEffortRow, Goal, TrainingActivity } from '../core/types'

/** Weeks of runs behind one point of performance. */
export const PERFORMANCE_WINDOW_WEEKS = 8
/** Runs a window needs to give a point. */
export const MIN_WINDOW_RUNS = 3
/** Shorter runs, or runs below this share of the heart-rate reserve, say little about speed. */
export const MIN_RUN_METERS = 3000
export const MIN_RESERVE_SHARE = 0.5
/** Resting heart rate assumed for the heart-rate reserve: it is not recorded. */
export const RESTING_HR = 50
/** How far the gain of runners spreads around the default (one standard deviation). */
export const GAIN_SPREAD = 0.0015
/** The gain is never below 0 (fitness making slower) or above this. */
export const MAX_GAIN = 0.008
/** Fewer points than this and the default gain is used as it is. */
export const MIN_POINTS = 8
/** Weeks ahead the back-test projects, the length of a typical campaign. */
export const BACKTEST_WEEKS = 12
/** Back-test samples needed before its error sets the range. */
export const MIN_BACKTEST_SAMPLES = 10
/** Spread (log of time) of a projection 12 weeks ahead without a back-test: about ±4%. */
export const DEFAULT_SPREAD = 0.04
/** The narrowest spread, however good the back-test. */
export const MIN_SPREAD = 0.01
/** z for an 80% range. */
const RANGE_Z = 1.2816
/** Training load per running km when the account's own runs say nothing: easy running. */
export const DEFAULT_LOAD_PER_KM = 6
/** Weeks of training behind the load per km and the other sports' load. */
const RECENT_WEEKS = 4

const RUNNING = new Set(['running', 'trail_running'])

// ── Performance and fitness ──────────────────────────────────────────────────


/**
 * How fast a run was for how hard it was: seconds per 10 km at its speed (grade-adjusted on
 * hills) divided by the share of the heart-rate reserve it took, so lower is fitter. Only the
 * ratio between runs matters. Null for a run too short, too easy or without heart rate.
 */
export function hrAdjustedSeconds(run: TrainingActivity, maxHr: number): number | null {
  if (!RUNNING.has(run.sport) || !run.avg_heart_rate || (run.distance_meters ?? 0) < MIN_RUN_METERS) return null
  const speed = run.grade_adjusted_speed || speedOf(run)
  const share = (run.avg_heart_rate - RESTING_HR) / (maxHr - RESTING_HR)
  if (!speed || share < MIN_RESERVE_SHARE || share > 1.1) return null
  return (10000 / speed) * share
}

export interface PerformancePoint {
  /** The day after the window. */
  day: Date
  /** Average fitness on the mornings of the window's runs: the fitness their speed shows. */
  ctl: number
  /** Median heart-rate-adjusted seconds of the window's runs (hrAdjustedSeconds). */
  seconds: number
}

/** Fitness on the morning of a day: the day before's, which the day's own load is not in yet. */
const ctlMorning = (ctlBy: Map<string, number>, day: Date) => ctlBy.get(dayKey(addDays(startOfDay(day), -1)))

const median = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Performance next to fitness, every 7 days from the first activity through today: the median
 * heart-rate-adjusted speed of the runs of the window before, with the average fitness on their
 * days. Windows with fewer than MIN_WINDOW_RUNS runs are left out, and so are the first weeks,
 * while fitness still builds up from nothing. Empty without a maximum heart rate.
 */
export function performanceHistory(activities: TrainingActivity[], maxHr: number | null, today = new Date()): PerformancePoint[] {
  if (!maxHr || maxHr <= RESTING_HR) return []
  const series = fitnessSeries(activities, today)
  if (!series.length) return []
  const ctlBy = new Map(series.map((d) => [dayKey(d.date), d.ctl]))
  const runs: { day: Date; seconds: number; ctl: number }[] = []
  for (const a of activities) {
    const day = parseDate(a.date)
    const seconds = hrAdjustedSeconds(a, maxHr)
    const ctl = day ? ctlMorning(ctlBy, day) : undefined
    if (day && seconds !== null && ctl !== undefined) runs.push({ day, seconds, ctl })
  }
  const end = addDays(startOfDay(today), 1)
  const points: PerformancePoint[] = []
  for (let day = addDays(series[0].date, Math.max(PERFORMANCE_WINDOW_WEEKS * 7, FITNESS_DAYS)); day <= end; day = addDays(day, 7)) {
    const from = addDays(day, -PERFORMANCE_WINDOW_WEEKS * 7)
    const window = runs.filter((r) => r.day >= from && r.day < day)
    if (window.length < MIN_WINDOW_RUNS) continue
    points.push({
      day,
      ctl: window.reduce((s, r) => s + r.ctl, 0) / window.length,
      seconds: median(window.map((r) => r.seconds)),
    })
  }
  return points
}

// ── Calibration ──────────────────────────────────────────────────────────────

export interface Calibration {
  /** Speed gain per unit of fitness benefit, as the log of time: what projections use. */
  gain: number
  /** What the own history alone says (unclamped), and its standard error; null with too little of it. */
  personalGain: number | null
  personalError: number | null
  /** Share of the gain that comes from the own history, 0–1. */
  weight: number
  points: number
  source: 'personal' | 'blended' | 'default'
}

const clampGain = (g: number) => Math.min(MAX_GAIN, Math.max(0, g))

const defaultCalibration = (points: number): Calibration => ({
  gain: DEFAULT_GAIN,
  personalGain: null,
  personalError: null,
  weight: 0,
  points,
  source: 'default',
})

/**
 * The speed gain per unit of fitness benefit: the slope of log(time) on the benefit of the
 * history's points, blended with DEFAULT_GAIN by how sure the history is of it (its standard
 * error against GAIN_SPREAD). A history whose fitness hardly varied, or whose speed is noisy,
 * says little. Weekly points share most of their window's runs, so the slope's standard error
 * counts the points once per window.
 */
export function calibrate(points: PerformancePoint[]): Calibration {
  if (points.length < MIN_POINTS) return defaultCalibration(points.length)
  const xs = points.map((p) => fitnessBenefit(p.ctl))
  const ys = points.map((p) => Math.log(p.seconds))
  const mx = xs.reduce((s, x) => s + x, 0) / xs.length
  const my = ys.reduce((s, y) => s + y, 0) / ys.length
  let sxx = 0
  let sxy = 0
  for (let i = 0; i < xs.length; i++) {
    sxx += (xs[i] - mx) ** 2
    sxy += (xs[i] - mx) * (ys[i] - my)
  }
  if (sxx === 0) return defaultCalibration(points.length)
  // Faster (lower log time) with more fitness is a positive gain
  const personalGain = -sxy / sxx
  const residual = ys.reduce((s, y, i) => s + (y - (my - personalGain * (xs[i] - mx))) ** 2, 0) / Math.max(1, ys.length - 2)
  const personalError = Math.sqrt((residual * PERFORMANCE_WINDOW_WEEKS) / sxx)
  // Precision-weighted: the own estimate against the spread of runners around the default
  const weight = personalError > 0 ? GAIN_SPREAD ** 2 / (GAIN_SPREAD ** 2 + personalError ** 2) : 1
  const gain = clampGain(weight * clampGain(personalGain) + (1 - weight) * DEFAULT_GAIN)
  const source = weight >= 2 / 3 ? 'personal' : weight >= 0.2 ? 'blended' : 'default'
  return { gain, personalGain, personalError, weight, points: points.length, source }
}


// ── Back-test ────────────────────────────────────────────────────────────────

export interface Backtest {
  horizonWeeks: number
  samples: number
  /** Root mean square of log(actual / projected): about the relative error. Null without samples. */
  error: number | null
  /** The same for assuming no change at all, to compare with. */
  baselineError: number | null
  /** Mean of log(actual / projected): above 0, projections were too fast. */
  bias: number | null
}

/**
 * Replays the history: from every point, project `horizonWeeks` ahead with the calibration of
 * the points up to then and the fitness that actually followed, and compare with the
 * performance then (both heart-rate-adjusted). It tests how fitness turns into speed, not whether training went as planned.
 */
export function backtest(points: PerformancePoint[], horizonWeeks = BACKTEST_WEEKS): Backtest {
  const byDay = new Map(points.map((p) => [dayKey(p.day), p]))
  const errors: number[] = []
  const baseline: number[] = []
  points.forEach((anchor, i) => {
    const later = byDay.get(dayKey(addDays(anchor.day, horizonWeeks * 7)))
    if (!later) return
    const { gain } = calibrate(points.slice(0, i + 1))
    const projected = anchor.seconds * fitnessFactor(gain, anchor.ctl, later.ctl)
    errors.push(Math.log(later.seconds / projected))
    baseline.push(Math.log(later.seconds / anchor.seconds))
  })
  const rms = (xs: number[]) => (xs.length ? Math.sqrt(xs.reduce((s, x) => s + x * x, 0) / xs.length) : null)
  return {
    horizonWeeks,
    samples: errors.length,
    error: rms(errors),
    baselineError: rms(baseline),
    bias: errors.length ? errors.reduce((s, x) => s + x, 0) / errors.length : null,
  }
}

/** The spread (log of time, one standard deviation) of a projection `weeks` ahead. */
export function projectionSpread(test: Pick<Backtest, 'samples' | 'error' | 'horizonWeeks'> | null, weeks: number): number {
  const known = test && test.samples >= MIN_BACKTEST_SAMPLES && test.error !== null
  const atHorizon = known ? test.error! : DEFAULT_SPREAD
  const horizon = known ? test.horizonWeeks : BACKTEST_WEEKS
  return Math.max(MIN_SPREAD, atHorizon * Math.sqrt(Math.max(1, weeks) / horizon))
}

// ── Projection ───────────────────────────────────────────────────────────────

export interface ProjectionOptions {
  /**
   * Running distance planned per week, this week first, through race week; the last value
   * holds for any weeks after. Without it, the average of the last 4 weeks continues.
   */
  plannedWeeklyMeters?: number[]
  today?: Date
  /** The maximum heart rate (thresholds of the training overview): without it the default gain. */
  maxHr?: number | null
  /** Reuse a calibration or back-test worked out before (they depend only on the history). */
  calibration?: Calibration
  backtest?: Backtest
  /** How the finish time is predicted (predictionMethods.ts); Personal Riegel by default. */
  method?: PredictionMethod
  /** Tanda's effect on Personal Riegel and VDOT: the running before race day against that before the effort. */
  tanda?: boolean
}

export interface Projection {
  method: PredictionMethod
  /** Projected finish time on race day, and the 80% range around it. */
  seconds: number
  low: number
  high: number
  /** Standard deviation of the projection, as the log of time. */
  spread: number
  /** The prediction today, from the same efforts with today's fitness and running. */
  todaySeconds: number
  ctlToday: number
  /**
   * The effort the projection starts from, and the fitness on its day: the speed it showed.
   * Null for the training-volume method, which needs no effort (ctlSource is then today's).
   */
  source: BestEffortRow | null
  ctlSource: number
  /** Fitness on the morning of race day. */
  ctlRace: number
  /** Factor fitness puts on the speed: below 1 is faster. */
  fitnessFactor: number
  /** Average running per week in the PREDICTION_WINDOW_WEEKS before race day, for the endurance. */
  weeklyMeters: number
  /** Whole weeks until race day. */
  weeks: number
  calibration: Calibration
  backtest: Backtest
}

/** Training load per running km of the recent runs, and the weekly load of everything else. */
export function recentLoads(activities: TrainingActivity[], today: Date): { perKm: number; otherWeekly: number } {
  const until = addDays(startOfDay(today), 1)
  const from = addDays(until, -RECENT_WEEKS * 7)
  let runLoad = 0
  let runMeters = 0
  let other = 0
  for (const a of topLevel(activities)) {
    const d = parseDate(a.date)
    if (!d || d < from || d >= until) continue
    if (RUNNING.has(a.sport) && a.distance_meters) {
      runLoad += a.load || 0
      runMeters += a.distance_meters
    } else {
      other += a.load || 0
    }
  }
  const perKm = runMeters > 0 && runLoad > 0 ? runLoad / (runMeters / 1000) : DEFAULT_LOAD_PER_KM
  return { perKm, otherWeekly: other / RECENT_WEEKS }
}

/** Fitness on the morning of `raceDay` when the planned weeks are run from tomorrow on. */
export function projectFitness(ctlToday: number, plannedWeeklyMeters: number[], perKm: number, otherWeekly: number, days: number): number {
  let ctl = ctlToday
  for (let day = 0; day < days; day++) {
    const week = plannedWeeklyMeters[Math.min(Math.floor(day / 7), plannedWeeklyMeters.length - 1)] ?? 0
    const load = ((week / 1000) * perKm + otherWeekly) / 7
    ctl += (load - ctl) / FITNESS_DAYS
  }
  return ctl
}

/**
 * A running goal's finish time on `raceDay` if the planned running is done. Every effort of
 * the last SOURCE_WEEKS near the race distance (road efforts for a road race) predicts it with
 * Riegel's formula, faster or slower by how the fitness the plan leads to differs from the
 * fitness on the effort's day (as learned from the history), and with the endurance the
 * weekly running before the race gives; the fastest prediction counts, as most efforts are
 * not all-out. Null when no effort can predict it.
 */
export function projectFinish(
  goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'>,
  activities: TrainingActivity[],
  efforts: BestEffortRow[],
  raceDay: Date,
  options: ProjectionOptions = {},
): Projection | null {
  const today = startOfDay(options.today ?? new Date())
  if (!canPredict(goal)) return null
  const distance = goal.distance_meters!
  const until = addDays(today, 1)
  const from = addDays(until, -SOURCE_WEEKS * 7)
  const sports = sourceSports(goal.sport)
  const candidates = efforts.filter((e) => {
    const d = parseDate(e.date)
    return sports.has(e.sport) && d !== null && d >= from && d < until
  })
  const series = fitnessSeries(activities, today)
  const ctlToday = series.length ? series[series.length - 1].ctl : 0
  const ctlBy = new Map(series.map((d) => [dayKey(d.date), d.ctl]))
  // An effort shows the speed at the fitness of its day; fitness moves on from there
  const ctlOn = (day: Date) => ctlMorning(ctlBy, day)

  const days = Math.max(0, Math.round((startOfDay(raceDay).getTime() - today.getTime()) / 86400000) - 1)
  const weeks = Math.ceil(days / 7)
  const recentWeekly = weeklyRunning(activities, addDays(today, 1), RECENT_WEEKS)
  const planned = options.plannedWeeklyMeters?.length ? options.plannedWeeklyMeters : [recentWeekly]
  const { perKm, otherWeekly } = recentLoads(activities, today)
  const ctlRace = projectFitness(ctlToday, planned, perKm, otherWeekly, days)

  // Endurance: the running of the PREDICTION_WINDOW_WEEKS before the race, planned and done
  const plannedWeeks = Array.from({ length: weeks }, (_, i) => planned[Math.min(i, planned.length - 1)])
  const fromPlan = plannedWeeks.slice(-PREDICTION_WINDOW_WEEKS)
  const fromHistory = PREDICTION_WINDOW_WEEKS - fromPlan.length
  const weeklyMeters =
    (fromPlan.reduce((s, m) => s + m, 0) + (fromHistory > 0 ? fromHistory * weeklyRunning(activities, addDays(today, 1), fromHistory) : 0)) /
    PREDICTION_WINDOW_WEEKS

  const points = options.calibration && options.backtest ? null : performanceHistory(activities, options.maxHr ?? null, today)
  const calibration = options.calibration ?? calibrate(points!)
  const test = options.backtest ?? backtest(points!)

  // The fastest prediction of the efforts, each brought to the fitness and running then
  const method = options.method ?? 'personal'
  const atRace = { ctlOn, ctl: ctlRace, gain: calibration.gain }
  const atToday = { ctlOn, ctl: ctlToday, gain: calibration.gain }
  const weeklyNow = weeklyRunning(activities, until)
  let race: { seconds: number; source: BestEffortRow | null; factor: number } | null = null
  let now: { seconds: number } | null = null
  // The running of the 8 weeks before race day, planned and done, at today's training pace (Tanda)
  const pace = recentTraining(activities, today).pace
  const fromPlanVolume = plannedWeeks.slice(-VOLUME_WEEKS)
  const fromHistoryVolume = VOLUME_WEEKS - fromPlanVolume.length
  const raceWeekly =
    (fromPlanVolume.reduce((s, m) => s + m, 0) + (fromHistoryVolume > 0 ? fromHistoryVolume * weeklyRunning(activities, until, fromHistoryVolume) : 0)) /
    VOLUME_WEEKS
  const nowWeekly = weeklyRunning(activities, until, VOLUME_WEEKS)
  const tanda = !!options.tanda && method !== 'volume'
  const volumeRace = tanda ? volumeCorrection(activities, raceWeekly, pace) : null
  const volumeNow = tanda ? volumeCorrection(activities, nowWeekly, pace) : null
  if (method === 'personal') {
    const exponent = personalExponent(goal, efforts, today)
    race = predictFrom(candidates, distance, weeklyMeters, atRace, exponent, volumeRace)
    now = predictFrom(candidates, distance, weeklyNow, atToday, exponent, volumeNow)
  } else if (method === 'vdot') {
    race = predictVdot(candidates, distance, atRace, volumeRace)
    now = predictVdot(candidates, distance, atToday, volumeNow)
  } else {
    if (pace === null) return null
    race = { seconds: tandaSeconds(raceWeekly, pace, distance), source: null, factor: 1 }
    now = { seconds: tandaSeconds(nowWeekly, pace, distance) }
  }
  if (!race || !now) return null
  const raceDayOfSource = race.source ? parseDate(race.source.date) : null
  const seconds = race.seconds
  const spread = projectionSpread(test, weeks)

  return {
    method,
    seconds,
    low: seconds * Math.exp(-spread * RANGE_Z),
    high: seconds * Math.exp(spread * RANGE_Z),
    spread,
    todaySeconds: now.seconds,
    ctlToday,
    source: race.source,
    ctlSource: (raceDayOfSource && ctlOn(raceDayOfSource)) ?? ctlToday,
    ctlRace,
    fitnessFactor: race.factor,
    weeklyMeters,
    weeks,
    calibration,
    backtest: test,
  }
}

// ── Verdict ──────────────────────────────────────────────────────────────────

export type ProjectionVerdict = 'on_track' | 'stretch' | 'unlikely'

export const VERDICT_LABELS: Record<ProjectionVerdict, string> = {
  on_track: 'On track',
  stretch: 'Stretch',
  unlikely: 'Unlikely',
}

/** A chance of making the target from this up is on track; below UNLIKELY_CHANCE unlikely. */
export const ON_TRACK_CHANCE = 0.75
export const UNLIKELY_CHANCE = 0.35

/** The standard normal distribution function (Abramowitz and Stegun 7.1.26, error below 1e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2
  const t = 1 / (1 + 0.3275911 * x)
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2
}

/** The chance of finishing within the target, from the projection and its spread. */
export function targetChance(projection: Pick<Projection, 'seconds' | 'spread'>, targetSeconds: number): number {
  return normalCdf(Math.log(targetSeconds / projection.seconds) / projection.spread)
}

/** On track from a ON_TRACK_CHANCE chance of making the target, unlikely below UNLIKELY_CHANCE. */
export function projectionVerdict(projection: Pick<Projection, 'seconds' | 'spread'>, targetSeconds: number): ProjectionVerdict {
  const chance = targetChance(projection, targetSeconds)
  if (chance >= ON_TRACK_CHANCE) return 'on_track'
  if (chance >= UNLIKELY_CHANCE) return 'stretch'
  return 'unlikely'
}

/** Where the gain comes from, in words. */
export function calibrationText(c: Calibration): string {
  if (c.source === 'personal') return 'Based on how your own speed for your heart rate followed your fitness.'
  if (c.source === 'blended') return 'Partly based on how your own speed for your heart rate followed your fitness, partly on a default.'
  return 'Based on a default: too little running with heart rate to learn from yet.'
}
