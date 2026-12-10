// The ways to predict a running race, used by every prediction in the app: the Best Efforts
// race predictor, a goal's predicted finish (dashboard, campaign chart, weekly paces) and the
// schemes projected to race day (fitnessProjection.ts). The runner picks one (predictionChoice.ts).
//
// - Personal Riegel: Riegel's formula with the fatigue exponent fitted on the runner's own best
//   efforts of the last year, or the textbook 1.06 until there are enough distances to fit it.
// - VDOT (Daniels & Gilbert): an effective VO2max from an effort (corrected for fitness), which
//   gives the time at the race distance. Computed from race times only, not from a watch or
//   lab VO2max.
// - Marathon volume (Tanda 2011): the marathon from the weekly distance and the average
//   training pace of the 8 weeks before, no race needed: the scheme's weeks set the distance.

import { fastestPerDistance, MIN_PREDICTION_SOURCE, PREDICTION_TARGETS, RIEGEL_EXPONENT, sameDistance } from '../training/performance'
import { DEFAULT_GAIN, fitnessFactor, morningFitness } from './fitnessGain'
import { ALL_RUNNING, parseDate } from '../format/format'
import { addDays, dayKey, startOfDay } from '../training/training'
import type { BestEffortRow, Campaign, Goal, TrainingActivity } from '../core/types'

export type PredictionMethod = 'personal' | 'vdot' | 'volume'

/** The methods to pick from, in order; the first available one is the default. */
export const PREDICTION_METHODS: PredictionMethod[] = ['personal', 'vdot', 'volume']

export const METHOD_LABELS: Record<PredictionMethod, string> = {
  personal: 'Personal Riegel',
  vdot: 'VDOT',
  volume: 'Marathon volume (Tanda)',
}

export const METHOD_DESCRIPTIONS: Record<PredictionMethod, string> = {
  personal: "Riegel's formula with a fatigue exponent fitted on your own best efforts: how much you slow down as the distance grows.",
  vdot: "Daniels' VDOT: an effective VO₂max from your best effort, which gives the time at the race distance.",
  volume: "Tanda's marathon model: your weekly distance and average training pace of 8 weeks, no race needed.",
}

const MARATHON = 42195
const isRun = (sport: string) => sport === 'running' || sport === 'trail_running'

// ── Building blocks ──────────────────────────────────────────────────────────

/** Weeks of training whose running sets the endurance of a prediction. */
export const PREDICTION_WINDOW_WEEKS = 12
/**
 * Weeks of efforts a prediction looks back on when the training is known: each effort is
 * corrected for how fitness moved since its day, so an older race still counts. Without the
 * training only the efforts of the PREDICTION_WINDOW_WEEKS count, as they are.
 */
export const SOURCE_WEEKS = 52
/** Weekly running distance, as a multiple of the race distance, that is enough for plain Riegel. */
export const FULL_VOLUME_FACTOR = 1.5
/** How much the exponent rises at no weekly distance at all (1.06 → 1.16). */
export const MAX_VOLUME_PENALTY = 0.1

/**
 * The fatigue exponent for a race: Riegel's 1.06 holds for runners whose training is enough
 * for the distance (about 1.5× the race distance a week); with less, they slow down more over
 * the distance, up to 1.16 for no running at all. Null weekly distance (unknown) keeps 1.06.
 */
export function volumeExponent(raceMeters: number, weeklyMeters: number | null): number {
  if (weeklyMeters === null) return RIEGEL_EXPONENT
  const enough = Math.min(1, weeklyMeters / (FULL_VOLUME_FACTOR * raceMeters))
  return RIEGEL_EXPONENT + MAX_VOLUME_PENALTY * (1 - enough)
}

/** Average running distance per week in the `weeks` weeks before `until`, in metres. */
export function weeklyRunning(
  activities: Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'>[],
  until: Date,
  weeks = PREDICTION_WINDOW_WEEKS,
): number {
  const from = addDays(until, -weeks * 7)
  let total = 0
  for (const a of activities) {
    if (!isRun(a.sport) || !a.distance_meters) continue
    const d = parseDate(a.date)
    if (d && d >= from && d < until) total += a.distance_meters
  }
  return total / weeks
}

/**
 * Efforts from this share of the race distance up to this multiple of it predict the race;
 * further off, Riegel's formula strays too far (unless there is nothing nearer).
 */
export const SOURCE_RANGE: [number, number] = [0.25, 2.5]

/**
 * The sports whose efforts predict a race: road running for a road race (trail runs are
 * slowed by the climbing and the ground), all running for a trail race.
 */
export function sourceSports(goalSport: string): Set<string> {
  return new Set(goalSport === 'trail_running' ? ['running', 'trail_running'] : ['running'])
}

/** The efforts that may predict a race of `distance`: long enough, and near it if any are. */
export function predictionSources<E extends Pick<BestEffortRow, 'distance_meters'>>(efforts: E[], distance: number): E[] {
  const long = efforts.filter((e) => e.distance_meters >= MIN_PREDICTION_SOURCE - 0.5)
  const near = long.filter((e) => e.distance_meters >= distance * SOURCE_RANGE[0] && e.distance_meters <= distance * SOURCE_RANGE[1])
  if (near.length) return near
  // Nothing near: only the closest distance, the least extrapolation
  const closest = long.reduce<E | null>(
    (best, e) => (!best || Math.abs(Math.log(e.distance_meters / distance)) < Math.abs(Math.log(best.distance_meters / distance)) ? e : best),
    null,
  )
  return closest ? long.filter((e) => e.distance_meters === closest.distance_meters) : []
}

/** Riegel's fatigue exponent from an effort to a race: higher for a longer race run on too little weekly distance. */
export const raceExponent = (sourceMeters: number, distance: number, weeklyMeters: number | null) =>
  // Only a longer race asks more endurance than the effort showed
  distance > sourceMeters ? volumeExponent(distance, weeklyMeters) : RIEGEL_EXPONENT

/** A prediction from a best effort. */
export interface Prediction {
  seconds: number
  source: BestEffortRow
  weeklyMeters: number | null
  exponent: number
  /** Factor the fitness since the effort put on the time: below 1 faster, 1 without fitness known. */
  factor: number
  /**
   * Seconds the weekly running added (positive) or took off: Riegel's exponent rising above the
   * base one on too little running, and with Tanda's effect the running against that before the effort.
   */
  volumeSeconds: number
}

/**
 * Tanda's effect on a prediction: the weekly running the prediction is for against that of the
 * VOLUME_WEEKS before each effort, at one training pace (see tandaFactor).
 */
export interface VolumeCorrection {
  /** Average running per week in the VOLUME_WEEKS before a day; null when those weeks are not all known. */
  weeklyBefore: (day: Date) => number | null
  /** Average running per week the prediction is for. */
  weekly: number
  /** Average training pace, in seconds per km. */
  pace: number
}

/** Corrects an effort's time for the fitness since its day. */
export interface FitnessCorrection {
  /** Fitness on the morning of a day, or undefined when not known. */
  ctlOn: (day: Date) => number | undefined
  /** Fitness the prediction is for. */
  ctl: number
  gain: number
}

/**
 * Riegel's prediction from efforts: from the effort that predicts the fastest time among those
 * near the race distance (predictionSources), with `baseExponent` (1.06, or a personal one)
 * rising for a longer race when the weekly distance is too little for it, and with `fitness`
 * each effort faster or slower by how fitness moved since its day. The fastest, as most efforts
 * are not all-out.
 */
export function predictFrom(
  efforts: BestEffortRow[],
  distance: number,
  weeklyMeters: number | null = null,
  fitness: FitnessCorrection | null = null,
  baseExponent = RIEGEL_EXPONENT,
  volume: VolumeCorrection | null = null,
): Prediction | null {
  // Without corrections the fastest per distance is enough; with them, each effort counts on its own
  const pool = fitness || volume ? efforts : fastestPerDistance(efforts)
  let best: Prediction | null = null
  for (const source of predictionSources(pool, distance)) {
    // The exponent rises on too little running for the race; Tanda's effect comes on top
    const exponent = baseExponent + raceExponent(source.distance_meters, distance, weeklyMeters) - RIEGEL_EXPONENT
    const factor = correction(source, fitness)
    const base = source.duration_seconds * factor * (distance / source.distance_meters) ** baseExponent
    const seconds = base * (distance / source.distance_meters) ** (exponent - baseExponent) * (volume ? tandaFactor(volume, source, distance) : 1)
    if (!best || seconds < best.seconds) best = { seconds, source, weeklyMeters, exponent, factor, volumeSeconds: seconds - base }
  }
  return best
}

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
  runs: (Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'> & { moving_seconds?: number })[],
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
    if ((r.moving_seconds ?? 0) > 0) {
      timedMeters += r.distance_meters
      seconds += r.moving_seconds!
    }
  }
  return { weeklyMeters: meters / VOLUME_WEEKS, activeWeeks: weeks.size, pace: timedMeters > 0 ? seconds / (timedMeters / 1000) : null }
}

// ── Predictions by method ────────────────────────────────────────────────────

/** The VDOT prediction: each effort's VDOT (after the fitness correction) at the race distance; the fastest counts. */
export function predictVdot(
  efforts: BestEffortRow[],
  distance: number,
  fitness: FitnessCorrection | null,
  volume: VolumeCorrection | null = null,
): Prediction | null {
  const pool = fitness || volume ? efforts : fastestPerDistance(efforts)
  let best: Prediction | null = null
  for (const source of predictionSources(pool, distance)) {
    const factor = correction(source, fitness)
    const base = vdotTime(vdot(source.distance_meters, source.duration_seconds * factor), distance)
    const seconds = volume ? base * tandaFactor(volume, source, distance) : base
    const ratio = Math.log(distance / source.distance_meters)
    // The exponent Riegel would have needed, for display
    const exponent = Math.abs(ratio) > 1e-6 ? Math.log(seconds / (source.duration_seconds * factor)) / ratio : RIEGEL_EXPONENT
    if (!best || seconds < best.seconds) best = { seconds, source, weeklyMeters: volume?.weekly ?? null, exponent, factor, volumeSeconds: seconds - base }
  }
  return best
}

/** The most Tanda's effect changes a time, faster or slower. */
export const MAX_TANDA_CHANGE = 0.1

/**
 * Tanda's effect on an effort's time: the marathon pace Tanda's model gives for the weekly
 * running now against that of the VOLUME_WEEKS before the effort, at the same training pace.
 * The model is fitted on the marathon; a shorter race gets a share of it in proportion to its
 * distance (a 10 km about a quarter), as endurance matters less there. Within MAX_TANDA_CHANGE.
 */
export function tandaFactor(volume: VolumeCorrection, source: Pick<BestEffortRow, 'date'>, distance: number): number {
  const day = parseDate(source.date)
  if (!day) return 1
  const then = volume.weeklyBefore(startOfDay(day))
  if (then === null) return 1
  const ratio = tandaPace(volume.weekly / 1000, volume.pace) / tandaPace(then / 1000, volume.pace)
  const factor = ratio ** Math.min(1, distance / MARATHON)
  return Math.min(1 + MAX_TANDA_CHANGE, Math.max(1 - MAX_TANDA_CHANGE, factor))
}

/**
 * Tanda's effect for a prediction with `weekly` metres of running a week, from the runs (for
 * the running before each effort) and the training pace; null without a training pace. The
 * running before an effort is unknown when its weeks reach back before the first activity:
 * the history may simply not go back that far, so such an effort keeps its time.
 */
export function volumeCorrection(runs: PredictionRun[], weekly: number, pace: number | null): VolumeCorrection | null {
  if (pace === null) return null
  let first: Date | null = null
  for (const r of runs) {
    const d = parseDate(r.date)
    if (d && (!first || d < first)) first = d
  }
  const known = first ? startOfDay(first) : null
  const cache = new Map<string, number | null>()
  return {
    weekly,
    pace,
    weeklyBefore: (day) => {
      const k = dayKey(day)
      if (!cache.has(k)) cache.set(k, known && addDays(day, -VOLUME_WEEKS * 7) >= known ? weeklyRunning(runs, day, VOLUME_WEEKS) : null)
      return cache.get(k)!
    },
  }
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
  activities: (Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'> & { moving_seconds?: number })[],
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

/**
 * The method to predict `goal` with when the runner picked `choice` (null: none yet): the pick
 * when it can predict the goal, else the first method that can.
 */
export const methodFor = (
  goal: Pick<Goal, 'sport' | 'distance_meters'>,
  activities: (Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'> & { moving_seconds?: number })[],
  efforts: BestEffortRow[],
  choice: PredictionMethod | null,
  today = new Date(),
): PredictionMethod => pickMethod(methodAvailability(goal, activities, efforts, today), choice)

// ── Predicting a race ────────────────────────────────────────────────────────

/** The best-efforts filter for a goal's sport: all running for a run or trail goal. */
export function effortSport(sport: string): string {
  return sport === 'running' || sport === 'trail_running' ? ALL_RUNNING : sport
}

/** Whether a predicted finish time makes sense for a goal: a running race or PR over a distance. */
export const canPredict = (goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'>) =>
  (goal.sport === 'running' || goal.sport === 'trail_running') && !!goal.distance_meters

/** A predicted finish time, by any method. */
export interface MethodPrediction {
  method: PredictionMethod
  seconds: number
  /** The effort it comes from; null for the training-volume method. */
  source: BestEffortRow | null
  /** Average running per week behind it, when known. */
  weeklyMeters: number | null
  /** Riegel's exponent used, or the one VDOT works out to; null for the training-volume method. */
  exponent: number | null
  /** Factor the fitness since the effort put on the time: below 1 faster, 1 without fitness known. */
  factor: number
  /** Seconds too little weekly running added (Personal Riegel only). */
  volumeSeconds: number
}

/** The runs a prediction looks at: running for the volume, all sports' load for the fitness. */
export type PredictionRun = Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'> &
  Partial<Pick<TrainingActivity, 'load' | 'parent_id' | 'moving_seconds'>>

/** Fitness on the mornings of the days through `until`, as a correction lookup. */
function fitnessLookup(runs: PredictionRun[], until: Date) {
  const ctl = morningFitness(runs, until, parseDate)
  return (day: Date) => ctl.get(dayKey(day))
}

/**
 * The prediction of a race of `distance` by `method`, from `efforts` already narrowed to the
 * window and sports, on the day before `until`. Null when the method cannot predict it: no
 * effort near enough, or for the training-volume method no marathon or too little training.
 */
export function predictWith(
  method: PredictionMethod,
  distance: number,
  efforts: BestEffortRow[],
  weeklyMeters: number | null,
  fitness: FitnessCorrection | null,
  runs: PredictionRun[] | undefined,
  until: Date,
  tanda = false,
): MethodPrediction | null {
  if (method === 'volume') {
    if (!runs || distance < VOLUME_DISTANCE[0] || distance > VOLUME_DISTANCE[1]) return null
    const t = recentTraining(runs, addDays(until, -1))
    if (t.activeWeeks < MIN_ACTIVE_WEEKS || t.pace === null || t.weeklyMeters < MIN_VOLUME_METERS) return null
    return { method, seconds: tandaSeconds(t.weeklyMeters, t.pace, distance), source: null, weeklyMeters: t.weeklyMeters, exponent: null, factor: 1, volumeSeconds: 0 }
  }
  const volume = tanda && runs ? volumeCorrection(runs, weeklyRunning(runs, until, VOLUME_WEEKS), recentTraining(runs, addDays(until, -1)).pace) : null
  if (method === 'vdot') {
    const p = predictVdot(efforts, distance, fitness, volume)
    return p ? { method, ...p } : null
  }
  const exponent = fitExponent(fastestPerDistance(efforts.filter((e) => e.distance_meters >= MIN_PREDICTION_SOURCE - 0.5))) ?? RIEGEL_EXPONENT
  const p = predictFrom(efforts, distance, weeklyMeters, fitness, exponent, volume)
  return p ? { method, ...p } : null
}

/**
 * A goal's predicted finish time today by `method`. With the training (`runs`): from the
 * efforts of the last SOURCE_WEEKS, each corrected for how fitness moved since its day (by
 * `gain`), and the running of the last PREDICTION_WINDOW_WEEKS for the endurance. Without it:
 * from the efforts of the last PREDICTION_WINDOW_WEEKS as they are.
 */
export function predictToday(
  goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'>,
  efforts: BestEffortRow[],
  today = new Date(),
  runs?: PredictionRun[],
  gain = DEFAULT_GAIN,
  method: PredictionMethod = 'personal',
  tanda = false,
): MethodPrediction | null {
  if (!canPredict(goal)) return null
  const until = addDays(startOfDay(today), 1)
  const from = addDays(until, -(runs ? SOURCE_WEEKS : PREDICTION_WINDOW_WEEKS) * 7)
  const sports = sourceSports(goal.sport)
  const recent = efforts.filter((e) => {
    const d = parseDate(e.date)
    return sports.has(e.sport) && d !== null && d >= from && d < until
  })
  const ctlOn = runs ? fitnessLookup(runs, until) : null
  const fitness = ctlOn ? { ctlOn, ctl: ctlOn(until) ?? 0, gain } : null
  return predictWith(method, goal.distance_meters!, recent, runs ? weeklyRunning(runs, until) : null, fitness, runs, until, tanda)
}

export interface PredictionPoint extends MethodPrediction {
  /** The day the prediction was made with what was known then. */
  day: Date
}

/**
 * The predicted finish time of a goal at the end of each week of its campaign so far, as
 * predictToday would have made it then: does the training bring the target closer?
 */
export function predictionTrend(
  goal: Pick<Goal, 'distance_meters'> & { sport?: string },
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  efforts: BestEffortRow[],
  today = new Date(),
  runs?: PredictionRun[],
  gain = DEFAULT_GAIN,
  method: PredictionMethod = 'personal',
  tanda = false,
): PredictionPoint[] {
  const start = parseDate(campaign.start_date)
  const last = parseDate(campaign.end_date)
  if (!goal.distance_meters || !start || !last) return []
  const end = startOfDay(today) < addDays(startOfDay(last), 1) ? addDays(startOfDay(today), 1) : addDays(startOfDay(last), 1)
  const ctlOn = runs ? fitnessLookup(runs, end) : null
  const sports = sourceSports(goal.sport ?? 'running')
  const dated = efforts
    .filter((e) => sports.has(e.sport))
    .map((e) => [e, parseDate(e.date)] as const)
    .filter((p): p is [BestEffortRow, Date] => p[1] !== null)
  const points: PredictionPoint[] = []
  for (let day = addDays(startOfDay(start), 7); ; day = addDays(day, 7)) {
    const until = day < end ? day : end
    const from = addDays(until, -(ctlOn ? SOURCE_WEEKS : PREDICTION_WINDOW_WEEKS) * 7)
    const weekly = runs ? weeklyRunning(runs, until) : null
    const fitness = ctlOn ? { ctlOn, ctl: ctlOn(until) ?? 0, gain } : null
    const window = dated.filter(([, d]) => d >= from && d < until).map(([e]) => e)
    const prediction = predictWith(method, goal.distance_meters, window, weekly, fitness, runs, until, tanda)
    if (prediction) points.push({ day: addDays(until, -1), ...prediction })
    if (until >= end) break
  }
  return points
}

/** Weeks of predictions the Best Efforts chart shows. */
export const HISTORY_WEEKS = 52

/**
 * The prediction of a race of `distance` at the end of each of the last `weeks` weeks, as
 * predictToday would have made it then, for running of `sport` (trail running uses trail
 * efforts too): how the predicted time moved.
 */
export function predictionHistory(
  method: PredictionMethod,
  sport: string,
  distance: number,
  efforts: BestEffortRow[],
  runs: PredictionRun[] | undefined,
  today = new Date(),
  tanda = false,
  weeks = HISTORY_WEEKS,
): PredictionPoint[] {
  const goalSport = sport === 'trail_running' ? 'trail_running' : 'running'
  const start = addDays(startOfDay(today), -weeks * 7 + 1)
  return predictionTrend({ distance_meters: distance, sport: goalSport }, { start_date: dayKey(start), end_date: dayKey(today) }, efforts, today, runs, DEFAULT_GAIN, method, tanda)
}

/** A race predicted for the Best Efforts page, with the record at the distance. */
export interface PredictedRace {
  target: number
  prediction: MethodPrediction
  /** The all-time record at the target distance, if any. */
  record: BestEffortRow | null
}

/**
 * The 5 km, 10 km, half and full marathon predicted today by `method` for running of `sport`
 * (trail running uses trail efforts too), as predictToday predicts a goal. The training-volume
 * method only predicts the marathon.
 */
export function predictRaceTimes(
  method: PredictionMethod,
  sport: string,
  efforts: BestEffortRow[],
  runs: PredictionRun[] | undefined,
  today = new Date(),
  tanda = false,
): PredictedRace[] {
  const goalSport = sport === 'trail_running' ? 'trail_running' : 'running'
  const records = fastestPerDistance(efforts)
  return PREDICTION_TARGETS.flatMap((target) => {
    const prediction = predictToday({ kind: 'race', sport: goalSport, distance_meters: target }, efforts, today, runs, DEFAULT_GAIN, method, tanda)
    return prediction ? [{ target, prediction, record: records.find((r) => sameDistance(r.distance_meters, target)) ?? null }] : []
  })
}
