// Ways to predict a running race, to choose from when a campaign's schemes are projected to
// race day (fitnessProjection.ts). Every method starts from what is known today and is played
// forward the same way: the fitness (CTL) the scheme leads to and the running it plans.
//
// The picker offers three (PREDICTION_METHODS); 'riegel' is the plain projection that the
// campaign length suggestion and other callers keep using.
//
// - Personal Riegel: Riegel's formula with the fatigue exponent fitted on the runner's own best
//   efforts of the last year, or the textbook 1.06 until there are enough distances to fit it.
// - VDOT (Daniels & Gilbert): an effective VO2max from an effort (corrected for fitness), which
//   gives the time at the race distance. Computed from race times only, not from a watch or
//   lab VO2max.
// - Marathon volume (Tanda 2011): the marathon from the weekly distance and the average
//   training pace of the 8 weeks before, no race needed: the scheme's weeks set the distance.

import { fastestPerDistance, MIN_PREDICTION_SOURCE, RIEGEL_EXPONENT } from './performance'
import { predictionSources, raceExponent, SOURCE_WEEKS, sourceSports } from './campaignTools'
import type { FitnessCorrection, Prediction } from './campaignTools'
import { fitnessFactor } from './fitnessGain'
import { parseDate } from './format'
import { addDays, startOfDay } from './training'
import type { BestEffortRow, Goal, TrainingActivity } from './types'

export type PredictionMethod = 'riegel' | 'personal' | 'vdot' | 'volume'

/** The methods the picker offers, in its order; the first available one is the default. */
export const PREDICTION_METHODS: PredictionMethod[] = ['personal', 'vdot', 'volume']

export const METHOD_LABELS: Record<PredictionMethod, string> = {
  riegel: 'Riegel + fitness',
  personal: 'Personal Riegel',
  vdot: 'VDOT',
  volume: 'Marathon volume (Tanda)',
}

export const METHOD_DESCRIPTIONS: Record<PredictionMethod, string> = {
  riegel: "Riegel's formula (exponent 1.06) on your best effort near the distance, corrected for how your fitness grows.",
  personal: "Riegel's formula with a fatigue exponent fitted on your own best efforts: how much you slow down as the distance grows.",
  vdot: "Daniels' VDOT: an effective VO₂max from your best effort, which gives the time at the race distance.",
  volume: "Tanda's marathon model: the weekly distance of the scheme and your average training pace, no race needed.",
}

const MARATHON = 42195
const isRun = (sport: string) => sport === 'running' || sport === 'trail_running'

// ── Personal Riegel ──────────────────────────────────────────────────────────

/** Fitted exponents stay in this range: outside it, one odd effort is to blame. */
export const PERSONAL_EXPONENT_RANGE = [1.02, 1.15] as const
/** The longest and shortest effort must be at least this far apart to fit a slope. */
export const MIN_DISTANCE_RATIO = 1.5

/**
 * The fatigue exponent of a runner: the least-squares slope of log(time) against log(distance)
 * over the fastest efforts per distance, clamped to PERSONAL_EXPONENT_RANGE. Null with fewer
 * than two distances or when they are too close together.
 */
export function fitExponent(sources: Pick<BestEffortRow, 'distance_meters' | 'duration_seconds'>[]): number | null {
  if (sources.length < 2) return null
  const distances = sources.map((s) => s.distance_meters)
  if (Math.max(...distances) / Math.min(...distances) < MIN_DISTANCE_RATIO) return null
  const xs = sources.map((s) => Math.log(s.distance_meters))
  const ys = sources.map((s) => Math.log(s.duration_seconds))
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  let num = 0
  let den = 0
  xs.forEach((x, i) => {
    num += (x - mx) * (ys[i] - my)
    den += (x - mx) ** 2
  })
  const [low, high] = PERSONAL_EXPONENT_RANGE
  return Math.min(high, Math.max(low, num / den))
}

// ── VDOT (Daniels & Gilbert) ─────────────────────────────────────────────────

/** Oxygen cost (ml/kg/min) of running at `v` metres per minute. */
export const oxygenCost = (v: number) => -4.6 + 0.182258 * v + 0.000104 * v * v

/** The fraction of VO2max that can be held for `minutes`. */
export const sustainableFraction = (minutes: number) =>
  0.8 + 0.1894393 * Math.exp(-0.012778 * minutes) + 0.2989558 * Math.exp(-0.1932605 * minutes)

/** VDOT of a performance: `seconds` over `meters`. */
export function vdot(meters: number, seconds: number): number {
  const minutes = seconds / 60
  return oxygenCost(meters / minutes) / sustainableFraction(minutes)
}

/** The race time over `meters` that matches a VDOT, by bisection. */
export function vdotTime(value: number, meters: number): number {
  let low = 1 // minutes
  let high = 1000
  for (let i = 0; i < 100; i++) {
    const mid = (low + high) / 2
    // A longer time means a lower VDOT
    if (vdot(meters, mid * 60) > value) low = mid
    else high = mid
  }
  return ((low + high) / 2) * 60
}

// ── Training volume (Tanda) ──────────────────────────────────────────────────

/** Weeks of training Tanda's model looks at. */
export const VOLUME_WEEKS = 8
/** Weekly distance below which the model was not fitted. */
export const MIN_VOLUME_METERS = 20000
/** Weeks with running needed out of VOLUME_WEEKS: the model wants steady training. */
export const MIN_ACTIVE_WEEKS = 6
/** Race distances the model covers: a marathon. */
export const VOLUME_DISTANCE: [number, number] = [40000, 44500]

/**
 * Tanda's marathon pace in seconds per km from the weekly distance (km) and the average
 * training pace (seconds per km) of the 8 weeks before.
 */
export const tandaPace = (weeklyKm: number, trainingPace: number) =>
  17.1 + 140 * Math.exp(-0.0053 * weeklyKm) + 0.55 * trainingPace

export interface RecentTraining {
  /** Average running distance per week, in metres. */
  weeklyMeters: number
  /** Weeks with at least one run. */
  activeWeeks: number
  /** Average pace of all running, in seconds per km; null without timed runs. */
  pace: number | null
}

/** Running in the VOLUME_WEEKS weeks up to and including `today`. */
export function recentTraining(
  runs: Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters' | 'moving_seconds'>[],
  today: Date,
): RecentTraining {
  const until = addDays(startOfDay(today), 1)
  const from = addDays(until, -VOLUME_WEEKS * 7)
  let meters = 0
  let timedMeters = 0
  let seconds = 0
  const weeks = new Set<number>()
  for (const r of runs) {
    if (!isRun(r.sport) || !r.distance_meters) continue
    const d = parseDate(r.date)
    if (!d || d < from || d >= until) continue
    meters += r.distance_meters
    weeks.add(Math.floor((d.getTime() - from.getTime()) / (7 * 86_400_000)))
    if (r.moving_seconds > 0) {
      timedMeters += r.distance_meters
      seconds += r.moving_seconds
    }
  }
  return { weeklyMeters: meters / VOLUME_WEEKS, activeWeeks: weeks.size, pace: timedMeters > 0 ? seconds / (timedMeters / 1000) : null }
}

// ── Predictions by method ────────────────────────────────────────────────────

/**
 * Like predictFrom (campaignTools.ts), with Riegel's exponent replaced by a personal one: for
 * a longer race on too little weekly running it rises as much as the plain one would.
 */
export function predictPersonal(
  efforts: BestEffortRow[],
  distance: number,
  exponent: number,
  weeklyMeters: number | null,
  fitness: FitnessCorrection | null,
): Prediction | null {
  const pool = fitness ? efforts : fastestPerDistance(efforts)
  let best: Prediction | null = null
  for (const source of predictionSources(pool, distance)) {
    const k = exponent + raceExponent(source.distance_meters, distance, weeklyMeters) - RIEGEL_EXPONENT
    const factor = correction(source, fitness)
    const seconds = source.duration_seconds * factor * (distance / source.distance_meters) ** k
    if (!best || seconds < best.seconds) best = { seconds, source, weeklyMeters, exponent: k, factor }
  }
  return best
}

/** The VDOT prediction: each effort's VDOT (after the fitness correction) at the race distance; the fastest counts. */
export function predictVdot(efforts: BestEffortRow[], distance: number, fitness: FitnessCorrection | null): Prediction | null {
  const pool = fitness ? efforts : fastestPerDistance(efforts)
  let best: Prediction | null = null
  for (const source of predictionSources(pool, distance)) {
    const factor = correction(source, fitness)
    const seconds = vdotTime(vdot(source.distance_meters, source.duration_seconds * factor), distance)
    const ratio = Math.log(distance / source.distance_meters)
    // The exponent Riegel would have needed, for display
    const exponent = Math.abs(ratio) > 1e-6 ? Math.log(seconds / (source.duration_seconds * factor)) / ratio : RIEGEL_EXPONENT
    if (!best || seconds < best.seconds) best = { seconds, source, weeklyMeters: null, exponent, factor }
  }
  return best
}

/** Tanda's marathon time from the weekly distance and the training pace. */
export const tandaSeconds = (weeklyMeters: number, trainingPace: number, distance = MARATHON) =>
  tandaPace(weeklyMeters / 1000, trainingPace) * (distance / 1000)

function correction(source: BestEffortRow, fitness: FitnessCorrection | null): number {
  if (!fitness) return 1
  const day = parseDate(source.date)
  const then = day ? fitness.ctlOn(day) : undefined
  return then !== undefined ? fitnessFactor(fitness.gain, then, fitness.ctl) : 1
}

// ── Which methods can predict a goal ─────────────────────────────────────────

export type MethodAvailability =
  | { method: PredictionMethod; available: true; /** What the method found, e.g. "Your exponent is 1.09". */ detail: string }
  | { method: PredictionMethod; available: false; /** Why there is too little data, and what would fix it. */ reason: string }

/** The efforts of the last SOURCE_WEEKS that may predict the goal: its sports, 3 km or more. */
export function methodEfforts(goal: Pick<Goal, 'sport'>, efforts: BestEffortRow[], today: Date): BestEffortRow[] {
  const until = addDays(startOfDay(today), 1)
  const from = addDays(until, -SOURCE_WEEKS * 7)
  const sports = sourceSports(goal.sport)
  return efforts.filter((e) => {
    const d = parseDate(e.date)
    return sports.has(e.sport) && e.distance_meters >= MIN_PREDICTION_SOURCE - 0.5 && d !== null && d >= from && d < until
  })
}

/**
 * The personal exponent of the efforts that may predict a goal, or Riegel's 1.06 when it
 * cannot be fitted (fewer than two distances far enough apart).
 */
export const personalExponent = (goal: Pick<Goal, 'sport'>, efforts: BestEffortRow[], today: Date) =>
  fitExponent(fastestPerDistance(methodEfforts(goal, efforts, today))) ?? RIEGEL_EXPONENT

const km = (meters: number) => `${(meters / 1000).toFixed(1)} km`

/** The method to project with: the chosen one when it can predict the goal, else the first that can (VDOT when none can). */
export function pickMethod(methods: MethodAvailability[], choice: PredictionMethod | null): PredictionMethod {
  return (
    methods.find((m) => m.method === choice && m.available)?.method ?? methods.find((m) => m.available)?.method ?? 'vdot'
  )
}

/** For each method of the picker, whether it can predict the goal and, when not, why. */
export function methodAvailability(
  goal: Pick<Goal, 'sport' | 'distance_meters'>,
  activities: Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters' | 'moving_seconds'>[],
  efforts: BestEffortRow[],
  today = new Date(),
): MethodAvailability[] {
  const usable = methodEfforts(goal, efforts, today)
  const road = goal.sport === 'trail_running' ? '' : 'road '
  const noEfforts = `Needs a ${road}best effort of 3 km or more in the last year.`
  return PREDICTION_METHODS.map((method): MethodAvailability => {
    if (method === 'vdot') {
      if (!usable.length) return { method, available: false, reason: noEfforts }
      const best = fastestPerDistance(usable).reduce((a, b) =>
        vdot(b.distance_meters, b.duration_seconds) > vdot(a.distance_meters, a.duration_seconds) ? b : a,
      )
      return { method, available: true, detail: `Your best VDOT of the last year is ${vdot(best.distance_meters, best.duration_seconds).toFixed(1)}.` }
    }
    if (method === 'personal') {
      if (!usable.length) return { method, available: false, reason: noEfforts }
      const exponent = fitExponent(fastestPerDistance(usable))
      if (exponent === null) {
        return {
          method,
          available: true,
          detail: `The textbook exponent 1.06 for now: your own needs ${road}best efforts at two distances of 3 km or more, at least 1.5× apart (say 5 km and 10 km), in the last year.`,
        }
      }
      const shape = exponent > RIEGEL_EXPONENT + 0.005 ? 'you slow down more than most' : exponent < RIEGEL_EXPONENT - 0.005 ? 'you slow down less than most' : 'like most runners'
      return { method, available: true, detail: `Your exponent is ${exponent.toFixed(3)} (textbook 1.06): ${shape} as the distance grows.` }
    }
    const distance = goal.distance_meters ?? 0
    if (distance < VOLUME_DISTANCE[0] || distance > VOLUME_DISTANCE[1]) {
      return { method, available: false, reason: 'Tanda’s model only predicts the marathon.' }
    }
    const training = recentTraining(activities, today)
    if (training.activeWeeks < MIN_ACTIVE_WEEKS || training.pace === null) {
      return { method, available: false, reason: `Needs running in at least ${MIN_ACTIVE_WEEKS} of the last ${VOLUME_WEEKS} weeks; you ran in ${training.activeWeeks}.` }
    }
    if (training.weeklyMeters < MIN_VOLUME_METERS) {
      return {
        method,
        available: false,
        reason: `Needs at least ${MIN_VOLUME_METERS / 1000} km a week over the last ${VOLUME_WEEKS} weeks; you averaged ${km(training.weeklyMeters)}.`,
      }
    }
    const m = Math.floor(training.pace / 60)
    const s = String(Math.round(training.pace % 60)).padStart(2, '0')
    return { method, available: true, detail: `${km(training.weeklyMeters)} a week at ${m}:${s} /km on average over the last ${VOLUME_WEEKS} weeks.` }
  })
}
