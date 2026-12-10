// Tools around a goal and its campaign, shared by the web and mobile apps: the phases of a
// campaign, a pace band, comparing campaigns, tune-up races, a predicted finish time and a
// calendar file of the goals.

import { ALL_RUNNING, formatDuration, isSwimming, parseDate } from './format'
import { campaignPeriod, goalSummary, paceFromTime, paceUnit, targetPace } from './goals'
import type { CampaignWeek } from './goals'
import { fastestPerDistance, MIN_PREDICTION_SOURCE, RIEGEL_EXPONENT } from './performance'
import { addDays, dayKey, startOfDay } from './training'
import { DEFAULT_GAIN, fitnessFactor, morningFitness } from './fitnessGain'
import type { BestEffortRow, Campaign, CampaignActivity, Goal, TrainingActivity } from './types'

// ── Phases ───────────────────────────────────────────────────────────────────

export type PhaseName = 'Base' | 'Build' | 'Peak' | 'Taper'

export const PHASE_COLORS: Record<PhaseName, string> = {
  Base: '#3b82f6',
  Build: '#f59e0b',
  Peak: '#ef4444',
  Taper: '#22c55e',
}

export const PHASE_ADVICE: Record<PhaseName, string> = {
  Base: 'Base: build volume with mostly easy training.',
  Build: 'Build: add race-specific work, keep the long sessions coming.',
  Peak: 'Peak: the hardest weeks, with sessions at race pace.',
  Taper: 'Taper: less volume, keep some intensity, arrive fresh.',
}

export interface CampaignPhase {
  name: PhaseName
  /** First day. */
  start: Date
  /** The day after the last day. */
  end: Date
  /** Campaign weeks, 1-based, first and last. */
  firstWeek: number
  lastWeek: number
}

/** Weeks of taper before a race: longer races need longer. */
export function taperWeeks(distanceMeters: number | null): number {
  if (distanceMeters === null) return 2
  if (distanceMeters >= 30000) return 3
  if (distanceMeters >= 15000) return 2
  return 1
}

/**
 * The phases of a campaign, counted back from its last day (race day): a taper fitting the
 * main goal's distance, three peak weeks before it, and the weeks before that split into
 * base (55%) and build (45%). Short campaigns keep the taper and drop phases from the front.
 */
export function campaignPhases(campaign: Pick<Campaign, 'start_date' | 'end_date'>, main: Pick<Goal, 'distance_meters'> | null): CampaignPhase[] {
  const start = parseDate(campaign.start_date)
  const last = parseDate(campaign.end_date)
  if (!start || !last) return []
  const total = campaignPeriod(campaign).totalWeeks
  const taper = Math.min(total, taperWeeks(main?.distance_meters ?? null))
  const peak = Math.min(total - taper, 3)
  const rest = total - taper - peak
  const build = Math.round(rest * 0.45)
  const sizes: [PhaseName, number][] = [
    ['Base', rest - build],
    ['Build', build],
    ['Peak', peak],
    ['Taper', taper],
  ]
  const end = addDays(startOfDay(last), 1)
  const phases: CampaignPhase[] = []
  let week = 1
  for (const [name, weeks] of sizes) {
    if (weeks <= 0) continue
    const from = addDays(startOfDay(start), (week - 1) * 7)
    const to = addDays(startOfDay(start), (week - 1 + weeks) * 7)
    phases.push({ name, start: from, end: to < end ? to : end, firstWeek: week, lastWeek: week + weeks - 1 })
    week += weeks
  }
  return phases
}

/** The phase a day falls in, or null outside the campaign. */
export function phaseOn(phases: CampaignPhase[], day = new Date()): CampaignPhase | null {
  const d = startOfDay(day)
  return phases.find((p) => d >= p.start && d < p.end) ?? null
}

/** How far through a phase a moment is, from 0 (not started) to 1 (done). */
export function phaseProgress(phase: Pick<CampaignPhase, 'start' | 'end'>, now = new Date()): number {
  const span = phase.end.getTime() - phase.start.getTime()
  if (span <= 0) return 0
  return Math.min(1, Math.max(0, (now.getTime() - phase.start.getTime()) / span))
}

// ── Pace band ────────────────────────────────────────────────────────────────

export type SplitStrategy = 'even' | 'negative'

/** How much slower than average the start is, and faster the finish, in a negative split. */
export const NEGATIVE_SPLIT = 0.02

export interface SplitRow {
  /** Distance at the end of the split, in metres. */
  at: number
  label: string
  /** Time for this split and the total so far, in seconds. */
  split: number
  total: number
  pace: string
}

/** The distance per split: 100 m swimming, 5 km cycling, 1 km otherwise. */
export function splitStep(sport: string): number {
  if (isSwimming(sport)) return 100
  if (sport === 'cycling') return 5000
  return 1000
}

function distanceMark(meters: number, sport: string): string {
  if (isSwimming(sport)) return `${Math.round(meters)} m`
  const km = meters / 1000
  return `${Number.isInteger(Math.round(km * 1000) / 1000) ? km.toFixed(0) : km.toFixed(1)} km`
}

/**
 * The splits to run a goal's distance in its target time: at an even pace, or slowing from
 * NEGATIVE_SPLIT slower than average at the start to as much faster at the finish.
 */
export function splitTable(goal: Pick<Goal, 'distance_meters' | 'target_seconds' | 'sport'>, strategy: SplitStrategy): SplitRow[] {
  const distance = goal.distance_meters
  const target = goal.target_seconds
  if (!distance || !target) return []
  const step = splitStep(goal.sport)
  const pace = target / distance
  const d = strategy === 'negative' ? NEGATIVE_SPLIT : 0
  // Time from the start to a point: the integral of a pace that changes linearly
  const at = (x: number) => pace * (x * (1 + d) - (d * x * x) / distance)
  const rows: SplitRow[] = []
  for (let from = 0; from < distance - 0.5; from += step) {
    const to = Math.min(distance, from + step)
    const split = at(to) - at(from)
    rows.push({ at: to, label: distanceMark(to, goal.sport), split, total: at(to), pace: `${paceFromTime(split, to - from, goal.sport)} ${paceUnit(goal.sport)}` })
  }
  return rows
}

/** The first and second half of a split table, in seconds. */
export function halves(goal: Pick<Goal, 'distance_meters' | 'target_seconds'>, strategy: SplitStrategy): [number, number] | null {
  if (!goal.distance_meters || !goal.target_seconds) return null
  const d = strategy === 'negative' ? NEGATIVE_SPLIT : 0
  const first = (goal.target_seconds / 2) * (1 + d / 2)
  return [first, goal.target_seconds - first]
}

// ── Comparing campaigns ──────────────────────────────────────────────────────

export interface AlignedWeek {
  /** Weeks before race day: 0 is the last week, −1 the one before. */
  offset: number
  week: CampaignWeek
}

/** A campaign's weeks counted back from its last week, so campaigns of any length line up. */
export function alignedWeeks(weeks: CampaignWeek[]): AlignedWeek[] {
  return weeks.map((week) => ({ offset: week.number - weeks.length, week }))
}

export interface CampaignTotals {
  seconds: number
  meters: number
  count: number
  /** Hours of the biggest week. */
  biggestWeek: number
  /** Average hours per week. */
  averageWeek: number
}

/** Totals of a campaign's weeks; only the weeks up to `throughOffset` when given. */
export function campaignTotals(weeks: CampaignWeek[], throughOffset?: number): CampaignTotals {
  const counted = alignedWeeks(weeks).filter((w) => !w.week.future && (throughOffset === undefined || w.offset <= throughOffset))
  const seconds = counted.reduce((s, w) => s + w.week.seconds, 0)
  return {
    seconds,
    meters: counted.reduce((s, w) => s + w.week.meters, 0),
    count: counted.reduce((s, w) => s + w.week.count, 0),
    biggestWeek: Math.max(0, ...counted.map((w) => w.week.seconds)) / 3600,
    averageWeek: counted.length ? seconds / counted.length / 3600 : 0,
  }
}

/** The offset of the week a running campaign is in, for comparing "at the same point". */
export function currentOffset(weeks: CampaignWeek[]): number | undefined {
  const current = alignedWeeks(weeks).find((w) => w.week.current)
  return current?.offset
}

// ── Tune-up races ────────────────────────────────────────────────────────────

/** Races in the campaign that are not a goal yet: candidates for a B goal. */
export function tuneUpRaces(activities: CampaignActivity[], goals: Pick<Goal, 'activity_id'>[]): CampaignActivity[] {
  const linked = new Set(goals.map((g) => g.activity_id).filter((id) => id !== null))
  return activities.filter((a) => a.kind === 'race' && !a.excluded && !linked.has(a.id))
}

/** The body for a B goal made from a race that was run, so it is linked to that race. */
export function tuneUpGoal(race: CampaignActivity, campaignId: number): Record<string, unknown> {
  const day = parseDate(race.date)
  return {
    kind: 'race',
    name: race.name,
    sport: race.sport,
    distance_meters: race.distance_meters || null,
    target_seconds: null,
    date: day ? dayKey(day) : null,
    priority: 'B',
    campaign_id: campaignId,
  }
}

// ── Predicted finish ─────────────────────────────────────────────────────────

/** The best-efforts filter for a goal's sport: all running for a run or trail goal. */
export function effortSport(sport: string): string {
  return sport === 'running' || sport === 'trail_running' ? ALL_RUNNING : sport
}

/** Whether a predicted finish time makes sense for a goal: a running race over a distance. */
export const canPredict = (goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'>) =>
  goal.kind === 'race' && (goal.sport === 'running' || goal.sport === 'trail_running') && !!goal.distance_meters

export interface PredictionPoint {
  /** The day the prediction was made with what was known then. */
  day: Date
  seconds: number
  source: BestEffortRow
  /** Average running distance per week in the window before, when known. */
  weeklyMeters: number | null
  /** The fatigue exponent used: Riegel's 1.06, higher with too little weekly distance. */
  exponent: number
  /** Factor the fitness since the effort put on the time: below 1 faster, 1 without fitness known. */
  factor: number
}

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

const isRun = (sport: string) => sport === 'running' || sport === 'trail_running'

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

export interface Prediction {
  seconds: number
  source: BestEffortRow
  weeklyMeters: number | null
  exponent: number
  /** Factor the fitness since the effort put on the time: below 1 faster, 1 without fitness known. */
  factor: number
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
 * The prediction from efforts: Riegel from the effort that predicts the fastest time among
 * those near the race distance (predictionSources), with an exponent that grows when the
 * weekly distance is too little for the race, and with `fitness` each effort faster or slower
 * by how fitness moved since its day. The fastest, as most efforts are not all-out.
 */
export function predictFrom(
  efforts: BestEffortRow[],
  distance: number,
  weeklyMeters: number | null = null,
  fitness: FitnessCorrection | null = null,
): Prediction | null {
  // Without fitness the fastest per distance is enough; with it, each effort counts on its own
  const pool = fitness ? efforts : fastestPerDistance(efforts)
  let best: Prediction | null = null
  for (const source of predictionSources(pool, distance)) {
    const exponent = raceExponent(source.distance_meters, distance, weeklyMeters)
    const day = parseDate(source.date)
    const then = fitness && day ? fitness.ctlOn(day) : undefined
    const factor = fitness && then !== undefined ? fitnessFactor(fitness.gain, then, fitness.ctl) : 1
    const seconds = source.duration_seconds * factor * (distance / source.distance_meters) ** exponent
    if (!best || seconds < best.seconds) best = { seconds, source, weeklyMeters, exponent, factor }
  }
  return best
}

type PredictionRun = Pick<TrainingActivity, 'date' | 'sport' | 'distance_meters'> & Partial<Pick<TrainingActivity, 'load' | 'parent_id'>>

/** Fitness on the mornings of the days through `until`, as a correction lookup. */
function fitnessLookup(runs: PredictionRun[], until: Date) {
  const ctl = morningFitness(runs, until, parseDate)
  return (day: Date) => ctl.get(dayKey(day))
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
    const prediction = predictFrom(dated.filter(([, d]) => d >= from && d < until).map(([e]) => e), goal.distance_meters, weekly, fitness)
    if (prediction) points.push({ day: addDays(until, -1), ...prediction })
    if (until >= end) break
  }
  return points
}

/**
 * A goal's predicted finish time today. With the training (`runs`): from the efforts of the
 * last SOURCE_WEEKS, each corrected for how fitness moved since its day (by `gain`), and the
 * running of the last PREDICTION_WINDOW_WEEKS for the endurance. Without it: from the efforts
 * of the last PREDICTION_WINDOW_WEEKS as they are.
 */
export function predictToday(
  goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'>,
  efforts: BestEffortRow[],
  today = new Date(),
  runs?: PredictionRun[],
  gain = DEFAULT_GAIN,
): Prediction | null {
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
  return predictFrom(recent, goal.distance_meters!, runs ? weeklyRunning(runs, until) : null, fitness)
}

/** "Predicted 3:12:40, 2:20 under target": the latest prediction against the target. */
export function predictionText(goal: Pick<Goal, 'target_seconds'>, seconds: number): string {
  const text = `Predicted ${formatDuration(Math.round(seconds))}`
  if (!goal.target_seconds) return text
  const margin = Math.round(seconds - goal.target_seconds)
  if (margin === 0) return `${text}, right on target`
  return `${text}, ${formatDuration(Math.abs(margin))} ${margin < 0 ? 'under' : 'over'} target`
}

/**
 * What the weekly distance did to a prediction: "32 km a week, which adds 6 min" or
 * "70 km a week, enough for the distance"; null when it was not known.
 */
export function volumeText(
  p: { seconds: number; source: BestEffortRow; weeklyMeters: number | null; factor?: number },
  distance: number,
): string | null {
  if (p.weeklyMeters === null) return null
  const km = `${Math.round(p.weeklyMeters / 1000)} km a week`
  const plain = p.source.duration_seconds * (p.factor ?? 1) * (distance / p.source.distance_meters) ** RIEGEL_EXPONENT
  const minutes = Math.round((p.seconds - plain) / 60)
  return minutes >= 1 ? `${km}, which adds ${minutes} min` : `${km}, enough for the distance`
}

/** The prediction for a goal card: "Predicted 3h 12m 30s, 2:30 under target, from your best effort and 32 km a week …". */
export function predictionSummary(
  goal: Pick<Goal, 'target_seconds' | 'distance_meters'>,
  p: { seconds: number; source: BestEffortRow; weeklyMeters: number | null; factor?: number },
): string {
  if (p.weeklyMeters === null) return `${predictionText(goal, p.seconds)}, from your best effort of the last ${PREDICTION_WINDOW_WEEKS} weeks.`
  return `${predictionText(goal, p.seconds)}, from your best effort of the last year, adjusted to your fitness now, and ${Math.round(p.weeklyMeters / 1000)} km a week.`
}

// ── Calendar ─────────────────────────────────────────────────────────────────

const icsText = (text: string) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const icsDate = (d: Date) => dayKey(d).replace(/-/g, '')

/** Lines longer than 75 characters continue on the next line, which starts with a space. */
function fold(line: string): string {
  const parts: string[] = []
  for (let i = 0; i < line.length; i += i ? 74 : 75) parts.push(line.slice(i, i + (i ? 74 : 75)))
  return parts.join('\r\n ')
}

/**
 * An iCalendar file with each dated goal as an all-day event, to add race days and
 * deadlines to a calendar app.
 */
export function goalsCalendar(goals: Goal[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kinetic//Goals//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Kinetic goals']
  for (const goal of goals) {
    const day = parseDate(goal.date)
    if (!day) continue
    const target = goal.target_seconds ? ` · target ${formatDuration(goal.target_seconds)}` : ''
    const pace = targetPace(goal)
    const description = [goalSummary(goal), goal.target_seconds ? `Target ${formatDuration(goal.target_seconds)}${pace ? ` (${pace})` : ''}` : '', goal.notes ?? '']
      .filter(Boolean)
      .join('\n')
    lines.push(
      'BEGIN:VEVENT',
      `UID:kinetic-goal-${goal.id}`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${icsDate(day)}`,
      `DTEND;VALUE=DATE:${icsDate(addDays(day, 1))}`,
      `SUMMARY:${icsText(goal.kind === 'pr' ? `Deadline: ${goal.name}${target}` : `${goal.name}${target}`)}`,
      ...(goal.location ? [`LOCATION:${icsText(goal.location)}`] : []),
      ...(description ? [`DESCRIPTION:${icsText(description)}`] : []),
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return `${lines.map(fold).join('\r\n')}\r\n`
}
