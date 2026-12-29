// Tools around a goal and its campaign, shared by the web and mobile apps: the phases of a
// campaign, a pace band, comparing campaigns, tune-up races, a predicted finish time and a
// calendar file of the goals.

import { formatDuration, isSwimming, parseDate } from '../format/format'
import { campaignPeriod, campaignWeekStart, goalLegs, goalSummary, mainGoal, paceFromTime, paceUnit, fitsCampaign, targetPace } from './goals'
import type { CampaignWeek } from './goals'
import { addDays, dayKey, startOfDay } from '../training/training'
import { PREDICTION_WINDOW_WEEKS } from './predictionMethods'
import type { MethodPrediction, PredictionMethod } from './predictionMethods'
import type { Campaign, CampaignActivity, Goal } from '../core/types'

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

/**
 * A usual pace for a race in each sport, in metres per second, to tell how long a race without
 * a target takes: 6:00 /km running, 2:00 /100 m swimming, 25 km/h cycling, 18 km/h over a
 * triathlon or duathlon (transitions included), 5 km/h on foot.
 */
export const USUAL_RACE_SPEED: Record<string, number> = {
  running: 1000 / 360,
  trail_running: 1000 / 450,
  swimming: 100 / 120,
  cycling: 25 / 3.6,
  triathlon: 18 / 3.6,
  duathlon: 18 / 3.6,
  multisport: 18 / 3.6,
  hiking: 5 / 3.6,
  walking: 5 / 3.6,
}

/** What of a goal says how long its race takes. */
export type RaceGoal = Pick<Goal, 'sport' | 'distance_meters' | 'target_seconds'> & Partial<Pick<Goal, 'legs' | 'kind'>>

/** Time in the transitions of a multisport race, each. */
const TRANSITION_SECONDS = 150

/**
 * How long the main goal's race takes: its target time, else its distance (that of every leg, and
 * the transitions) at the sport's usual pace; null without either.
 */
export function raceSeconds(goal: RaceGoal | null): number | null {
  if (!goal) return null
  if (goal.target_seconds) return goal.target_seconds
  const legs = goalLegs(goal)
  if (legs?.every((l) => USUAL_RACE_SPEED[l.sport])) {
    return legs.reduce((sum, l) => sum + l.distance_meters / USUAL_RACE_SPEED[l.sport], (legs.length - 1) * TRANSITION_SECONDS)
  }
  const speed = USUAL_RACE_SPEED[goal.sport]
  return goal.distance_meters && speed ? goal.distance_meters / speed : null
}

/** Races over this long get a 3-week taper. */
export const LONG_RACE_SECONDS = 2.5 * 3600
/** Races over this long get a 2-week taper; shorter ones 1 week. */
export const MEDIUM_RACE_SECONDS = 75 * 60

/** Sports that need less taper than the length of their races says: hours on a bike do not wear like hours of running. */
const MAX_TAPER_WEEKS: Record<string, number> = { cycling: 2 }

/**
 * Weeks of taper before a race: the longer it takes, the longer the taper. Over 2½ hours (a
 * marathon, a 10 km open-water swim, an Olympic triathlon) 3 weeks, over 75 minutes (a half
 * marathon, a 3.8 km swim) 2, shorter 1. 2 weeks when how long it takes is not known.
 */
export function taperWeeks(seconds: number | null): number {
  if (seconds === null) return 2
  if (seconds > LONG_RACE_SECONDS) return 3
  if (seconds > MEDIUM_RACE_SECONDS) return 2
  return 1
}

/**
 * The phases of a campaign, counted back from its last day (race day): a taper fitting how long
 * the main goal's race takes, three peak weeks before it, and the weeks before that split into
 * base (55%) and build (45%). Short campaigns keep the taper and drop phases from the front.
 */
export function campaignPhases(
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  main: RaceGoal | null,
): CampaignPhase[] {
  const start = parseDate(campaign.start_date)
  const last = parseDate(campaign.end_date)
  if (!start || !last) return []
  const total = campaignPeriod(campaign).totalWeeks
  const taper = Math.min(total, taperWeeks(raceSeconds(main)), MAX_TAPER_WEEKS[main?.sport ?? ''] ?? Infinity)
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
    // Phases follow the Monday-to-Sunday weeks, within the campaign's first and last day
    const from = week === 1 ? startOfDay(start) : campaignWeekStart(campaign, week)
    const to = campaignWeekStart(campaign, week + weeks)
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

/** Races in the campaign of a sport that fits it and that are not a goal yet: candidates for a B goal. */
export function tuneUpRaces(activities: CampaignActivity[], goals: Pick<Goal, 'activity_id' | 'priority' | 'date' | 'sport'>[]): CampaignActivity[] {
  const linked = new Set(goals.map((g) => g.activity_id).filter((id) => id !== null))
  // A triathlon campaign takes swims, rides and runs too
  const sport = mainGoal(goals)?.sport
  return activities.filter((a) => a.kind === 'race' && !a.excluded && !linked.has(a.id) && (!sport || fitsCampaign(a.sport, sport)))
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

// The predictions themselves live in predictionMethods.ts; these names stay importable from here.
export {
  canPredict,
  effortSport,
  FULL_VOLUME_FACTOR,
  MAX_VOLUME_PENALTY,
  predictFrom,
  PREDICTION_WINDOW_WEEKS,
  predictionSources,
  predictionTrend,
  predictToday,
  raceExponent,
  SOURCE_RANGE,
  SOURCE_WEEKS,
  sourceSports,
  volumeExponent,
  weeklyRunning,
} from './predictionMethods'
export type { FitnessCorrection, MethodPrediction, Prediction, PredictionPoint, PredictionRun } from './predictionMethods'

/** "Predicted 3:12:40, 2:20 under target": the latest prediction against the target. */
export function predictionText(goal: Pick<Goal, 'target_seconds'>, seconds: number): string {
  const text = `Predicted ${formatDuration(Math.round(seconds))}`
  if (!goal.target_seconds) return text
  const margin = Math.round(seconds - goal.target_seconds)
  if (margin === 0) return `${text}, right on target`
  return `${text}, ${formatDuration(Math.abs(margin))} ${margin < 0 ? 'under' : 'over'} target`
}

/**
 * What the weekly distance did to a prediction: "32 km a week, which adds 6 min", "70 km a
 * week, which takes off 3 min" (Tanda's effect) or "70 km a week, enough for the distance";
 * null when it was not known or played no part (VDOT without Tanda's effect; for the volume
 * method it is the basis).
 */
export function volumeText(p: Pick<MethodPrediction, 'weeklyMeters' | 'volumeSeconds'> & { method?: PredictionMethod }): string | null {
  if (p.weeklyMeters === null || p.method === 'volume' || (p.method === 'vdot' && p.volumeSeconds === 0)) return null
  const km = `${Math.round(p.weeklyMeters / 1000)} km a week`
  const minutes = Math.round(p.volumeSeconds / 60)
  if (minutes >= 1) return `${km}, which adds ${minutes} min`
  if (minutes <= -1) return `${km}, which takes off ${-minutes} min`
  return `${km}, enough for the distance`
}

/** Where a prediction comes from, in words: "your best effort of the last year, adjusted to your fitness now, and 32 km a week". */
export function predictionBasis(p: Pick<MethodPrediction, 'method' | 'weeklyMeters'>): string {
  if (p.method === 'volume') return `your ${Math.round((p.weeklyMeters ?? 0) / 1000)} km a week and training pace of the last 8 weeks (Tanda)`
  const by = p.method === 'vdot' ? ' by VDOT' : ''
  if (p.weeklyMeters === null) return `your best effort of the last ${PREDICTION_WINDOW_WEEKS} weeks${by}`
  if (p.method === 'vdot') return `your best effort of the last year${by}, adjusted to your fitness now`
  return `your best effort of the last year, adjusted to your fitness now, and ${Math.round(p.weeklyMeters / 1000)} km a week`
}

/** The prediction for a goal card: "Predicted 3h 12m 30s, 2:30 under target, from your best effort and 32 km a week …". */
export function predictionSummary(goal: Pick<Goal, 'target_seconds' | 'distance_meters'>, p: Pick<MethodPrediction, 'method' | 'seconds' | 'weeklyMeters'>): string {
  return `${predictionText(goal, p.seconds)}, from ${predictionBasis(p)}.`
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
