// Suggested schemes for a campaign, shared by the web and mobile apps: different ways to train
// from now to the main goal's race, each played out week by week and projected to race day
// (fitnessProjection.ts), so the runner sees which ones get to the target.
//
// - Just enough: the lightest build-up whose projection makes the target with at least a 75%
//   chance (ON_TRACK_CHANCE). Without a target or a projection: a lighter version of Balanced.
// - Balanced: the usual build-up for the distance, with the ramp the suggestions always used.
// - With margin: more volume, a steeper ramp and an extra hard session in build weeks.
//
// Peaks follow the distance, but stay within reach of the most the runner ever ran.
//
// The schemes keep the campaign's dates and phases; the one chosen is stored on the campaign
// (CampaignScheme) and the weekly suggestions follow it.

import { campaignPeriod } from './goals'
import { campaignPhases } from './campaignTools'
import type { PhaseName } from './campaignTools'
import { backtest, calibrate, performanceHistory, projectFinish, projectionVerdict, targetChance } from './fitnessProjection'
import type { Backtest, Calibration, Projection, ProjectionVerdict } from './fitnessProjection'
import { parseDate } from './format'
import {
  canSuggest,
  HISTORY_WEEKS,
  kmText,
  LIGHT_WEEK_EVERY,
  LIGHT_WEEK_FACTOR,
  longRunMeters,
  MAX_RUNS,
  MIN_RUNS,
  MIN_WEEK_METERS,
  phaseRamp,
  rampedVolume,
  runningHistory,
  TAPER_FACTORS,
} from './suggestedWeek'
import { addDays, dayKey, startOfDay } from './training'
import type { BestEffortRow, Campaign, CampaignScheme, Goal, TrainingActivity } from './types'

export type SchemeKey = CampaignScheme['key']

export const SCHEME_LABELS: Record<SchemeKey, string> = {
  just_enough: 'Just enough',
  balanced: 'Balanced',
  with_margin: 'With margin',
}

interface Preset {
  ramp: number
  /** Runs a week on top of the usual number lately. */
  extraRuns: number
  hard_build: number
  hard_peak: number
}

export const SCHEME_PRESETS: Record<SchemeKey, Preset> = {
  just_enough: { ramp: 0.06, extraRuns: 0, hard_build: 1, hard_peak: 1 },
  balanced: { ramp: 0.07, extraRuns: 1, hard_build: 1, hard_peak: 2 },
  with_margin: { ramp: 0.1, extraRuns: 2, hard_build: 2, hard_peak: 2 },
}

/** Ramps above this count as steep. */
const STEEP_RAMP = 0.08
/** With margin peaks this much above Balanced. */
const MARGIN_FACTOR = 1.25
/** Without a target, Just enough peaks this much below Balanced. */
const LIGHTER_FACTOR = 0.8
/** Just enough is searched in steps of this many metres a week. */
const SEARCH_STEP = 2500
/** An easy day takes at most this much: more distance needs more runs. */
const MAX_RUN_METERS = 14000
/** A peak this much above the most the runner ever ran in 4 weeks gets a warning. */
const NEW_GROUND = 1.2
/** Peaks stay within these multiples of the most the runner ever ran in 4 weeks (or runs now). */
export const BALANCED_HISTORY_CAP = 1.3
export const MARGIN_HISTORY_CAP = 1.5

/** Weekly peak of the Balanced build-up for a race: 25 to 80 km, more for longer races. */
export function balancedPeak(raceMeters: number): number {
  return Math.round(Math.min(80000, Math.max(25000, 20000 + 1.4 * raceMeters)) / 500) * 500
}

export interface SchemeWeek {
  /** 1-based campaign week. */
  week: number
  start: Date
  phase: PhaseName
  meters: number
  longMeters: number
  hard: number
  light: boolean
}

/**
 * A scheme's weeks from `fromWeek` (1-based) through race week, starting from `level` metres a
 * week: base and build weeks ramp up to the peak (every LIGHT_WEEK_EVERY-th week lighter),
 * peak weeks hold, and the taper comes down from the volume before it, as the weekly
 * suggestions do.
 */
export function schemeWeeks(
  scheme: CampaignScheme,
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  main: Pick<Goal, 'distance_meters'>,
  level: number,
  fromWeek = 1,
): SchemeWeek[] {
  const start = parseDate(campaign.start_date)
  if (!start) return []
  const phases = campaignPhases(campaign, main)
  const total = campaignPeriod(campaign).totalWeeks
  const raceMeters = main.distance_meters ?? 10000
  let current = Math.max(level, MIN_WEEK_METERS)
  const weeks: SchemeWeek[] = []
  for (let week = Math.max(1, fromWeek); week <= total; week++) {
    const phase = phases.find((p) => week >= p.firstWeek && week <= p.lastWeek)?.name ?? 'Base'
    let meters: number
    let light = false
    if (phase === 'Taper') {
      meters = current * TAPER_FACTORS[Math.min(total - week, TAPER_FACTORS.length - 1)]
    } else if (phase === 'Peak') {
      meters = current
    } else if (week % LIGHT_WEEK_EVERY === 0) {
      meters = current * LIGHT_WEEK_FACTOR
      light = true
    } else {
      current = rampedVolume(current, phaseRamp(phase, scheme), scheme.peak_weekly_meters)
      meters = current
    }
    const hard = phase === 'Build' ? scheme.hard_build : phase === 'Peak' ? scheme.hard_peak : phase === 'Taper' ? 1 : 0
    weeks.push({
      week,
      start: addDays(startOfDay(start), (week - 1) * 7),
      phase,
      meters,
      longMeters: week === total ? raceMeters : longRunMeters(meters, phase, raceMeters),
      hard: Math.min(hard, scheme.runs_per_week - 1),
      light,
    })
  }
  return weeks
}

/** The most running the runner did in any 4 weeks in a row, as a weekly average. */
export function mostWeeklyRunning(activities: TrainingActivity[]): number {
  const byDay = new Map<string, number>()
  let first: Date | null = null
  let last: Date | null = null
  for (const a of activities) {
    if ((a.sport !== 'running' && a.sport !== 'trail_running') || !a.distance_meters) continue
    const d = parseDate(a.date)
    if (!d) continue
    const day = startOfDay(d)
    byDay.set(dayKey(day), (byDay.get(dayKey(day)) ?? 0) + a.distance_meters)
    if (!first || day < first) first = day
    if (!last || day > last) last = day
  }
  if (!first || !last) return 0
  const days: number[] = []
  for (let d = first; d <= last; d = addDays(d, 1)) days.push(byDay.get(dayKey(d)) ?? 0)
  let sum = 0
  let best = 0
  days.forEach((m, i) => {
    sum += m - (i >= 28 ? days[i - 28] : 0)
    best = Math.max(best, sum)
  })
  return best / 4
}

export interface SuggestedScheme {
  scheme: CampaignScheme
  label: string
  /** One line on what it is. */
  summary: string
  weeks: SchemeWeek[]
  /** The most a week reaches, and its long run then. */
  peakMeters: number
  longestRun: number
  /** Projected finish on race day, or null without a prediction. */
  projection: Projection | null
  /** Against the target, and the chance of making it; null without a target or projection. */
  verdict: ProjectionVerdict | null
  chance: number | null
  /** Risks and remarks. */
  notes: string[]
}

export interface SchemeSuggestions {
  kind: 'schemes'
  schemes: SuggestedScheme[]
  /** The campaign's chosen scheme played out with its own values, or null without one. */
  chosen: SuggestedScheme | null
  /** Running per week lately, which the schemes start from. */
  baselineMeters: number
  /** When no scheme makes the target: the time the most demanding one projects. */
  realisticSeconds: number | null
  calibration: Calibration | null
  backtest: Backtest | null
}

export interface SchemeOptions {
  efforts?: BestEffortRow[] | null
  /** Maximum heart rate (training overview thresholds), to learn how speed follows fitness. */
  maxHr?: number | null
  /** The campaign's chosen scheme, to play out as well. */
  chosen?: CampaignScheme | null
  today?: Date
}

/** The campaign week (1-based) a day falls in, below 1 before the campaign. */
const weekOf = (start: Date, day: Date) => Math.floor((startOfDay(day).getTime() - startOfDay(start).getTime()) / (7 * 86400000)) + 1

/**
 * Suggested schemes for a campaign towards its main goal (a running race over a distance),
 * from the running of the last weeks; null when no scheme can be suggested: no such goal, or
 * the campaign is over.
 */
export function suggestSchemes(
  campaign: Pick<Campaign, 'start_date' | 'end_date' | 'goals'>,
  main: Goal | null,
  activities: TrainingActivity[],
  options: SchemeOptions = {},
): SchemeSuggestions | null {
  const today = startOfDay(options.today ?? new Date())
  if (!canSuggest(main)) return null
  const goal = main!
  const start = parseDate(campaign.start_date)
  const end = parseDate(campaign.end_date)
  if (!start || !end || startOfDay(end) < today) return null
  const raceMeters = goal.distance_meters!
  const raceDay = goal.date ? (parseDate(goal.date) ?? startOfDay(end)) : startOfDay(end)

  // Where the schemes start: this week of the campaign, or its first week
  const fromWeek = Math.max(1, weekOf(start, today))
  const history = runningHistory(activities, today)
  const baselineMeters = history.reduce((s, w) => s + w.meters, 0) / HISTORY_WEEKS
  const runDays = history.map((w) => w.days).filter((d) => d > 0).sort((a, b) => a - b)
  const usualRuns = runDays.length ? runDays[Math.floor(runDays.length / 2)] : MIN_RUNS
  const most = mostWeeklyRunning(activities)

  // The history says how speed follows fitness: work it out once for every scheme
  const efforts = options.efforts ?? []
  const points = efforts.length ? performanceHistory(activities, options.maxHr ?? null, today) : []
  const calibration = efforts.length ? calibrate(points) : null
  const test = efforts.length ? backtest(points) : null

  const evaluate = (scheme: CampaignScheme): SuggestedScheme => {
    const weeks = schemeWeeks(scheme, campaign, goal, baselineMeters, fromWeek)
    const peakWeek = weeks.reduce<SchemeWeek | null>((best, w) => (w.phase !== 'Taper' && (!best || w.meters > best.meters) ? w : best), null)
    // Planned running per week from today: the weeks before the campaign keep today's level
    const planned: number[] = []
    for (let day = today; day < raceDay; day = addDays(day, 7)) {
      const week = weekOf(start, day)
      planned.push(week < fromWeek ? Math.max(baselineMeters, MIN_WEEK_METERS) : (weeks[Math.min(week - fromWeek, weeks.length - 1)]?.meters ?? baselineMeters))
    }
    const projection =
      calibration && test
        ? projectFinish(goal, activities, efforts, raceDay, { today, plannedWeeklyMeters: planned, maxHr: options.maxHr, calibration, backtest: test })
        : null
    const verdict = projection && goal.target_seconds ? projectionVerdict(projection, goal.target_seconds) : null
    const chance = projection && goal.target_seconds ? targetChance(projection, goal.target_seconds) : null
    const peakMeters = peakWeek?.meters ?? baselineMeters
    const notes: string[] = []
    if (scheme.ramp > STEEP_RAMP) notes.push(`Steep: up to ${Math.round(scheme.ramp * 100)}% more a week. Back off when you feel worn.`)
    if (most > 0 && peakMeters > most * NEW_GROUND) notes.push(`${kmText(peakMeters)} a week is more than you have ever run (${kmText(most)}).`)
    if (peakWeek && peakMeters < scheme.peak_weekly_meters * 0.95) {
      notes.push(`There is not enough time to ramp up to ${kmText(scheme.peak_weekly_meters)} a week: it gets to ${kmText(peakMeters)}.`)
    }
    return {
      scheme,
      label: SCHEME_LABELS[scheme.key],
      summary: `${scheme.runs_per_week} runs a week, up to ${kmText(peakMeters)}, ${hardText(scheme)}`,
      weeks,
      peakMeters,
      longestRun: Math.max(0, ...weeks.filter((w) => w.week !== weeks[weeks.length - 1].week).map((w) => w.longMeters)),
      projection,
      verdict,
      chance,
      notes,
    }
  }

  const build = (key: SchemeKey, peak: number): SuggestedScheme => {
    const preset = SCHEME_PRESETS[key]
    return evaluate({
      key,
      runs_per_week: Math.min(MAX_RUNS, Math.max(MIN_RUNS, usualRuns + preset.extraRuns, Math.ceil(peak / MAX_RUN_METERS))),
      peak_weekly_meters: Math.round(peak / 500) * 500,
      ramp: preset.ramp,
      hard_build: preset.hard_build,
      hard_peak: preset.hard_peak,
    })
  }

  // The distance asks for a peak; the runner's own history says how far it can go
  const ground = Math.max(most, baselineMeters, MIN_WEEK_METERS)
  const balanced = build('balanced', Math.min(balancedPeak(raceMeters), ground * BALANCED_HISTORY_CAP))
  const margin = build('with_margin', Math.min(110000, balancedPeak(raceMeters) * MARGIN_FACTOR, ground * MARGIN_HISTORY_CAP))

  // Just enough: the lightest peak whose projection is on track for the target
  let justEnough: SuggestedScheme | null = null
  let realisticSeconds: number | null = null
  const target = goal.target_seconds
  if (target && margin.projection) {
    const lowest = Math.max(MIN_WEEK_METERS, Math.min(baselineMeters, margin.scheme.peak_weekly_meters))
    for (let peak = lowest; peak <= margin.scheme.peak_weekly_meters; peak += SEARCH_STEP) {
      const candidate = build('just_enough', peak)
      if (candidate.verdict === 'on_track') {
        justEnough = candidate
        break
      }
    }
    if (margin.verdict === 'unlikely') realisticSeconds = margin.projection.seconds
  } else {
    justEnough = build('just_enough', balanced.scheme.peak_weekly_meters * LIGHTER_FACTOR)
    justEnough.label = 'Lighter'
  }

  return {
    kind: 'schemes',
    schemes: [justEnough, balanced, margin].filter((s): s is SuggestedScheme => s !== null),
    chosen: options.chosen ? evaluate(options.chosen) : null,
    baselineMeters,
    realisticSeconds,
    calibration,
    backtest: test,
  }
}

/** "1 hard session a week, 2 at the peak" */
export function hardText(scheme: Pick<CampaignScheme, 'hard_build' | 'hard_peak'>): string {
  const n = (k: number) => `${k} hard session${k === 1 ? '' : 's'}`
  return scheme.hard_build === scheme.hard_peak
    ? `${n(scheme.hard_build)} a week from the build on`
    : `${n(scheme.hard_build)} a week, ${scheme.hard_peak} at the peak`
}

/** "62%": a chance, never shown as 0% or 100%. */
export const chanceText = (chance: number) => `${Math.round(Math.min(0.99, Math.max(0.01, chance)) * 100)}%`

/** Whether two schemes are the same (a suggestion and the chosen one). */
export const sameScheme = (a: CampaignScheme | null, b: CampaignScheme | null) =>
  !!a &&
  !!b &&
  a.key === b.key &&
  a.runs_per_week === b.runs_per_week &&
  a.peak_weekly_meters === b.peak_weekly_meters &&
  a.ramp === b.ramp &&
  a.hard_build === b.hard_build &&
  a.hard_peak === b.hard_peak

/** A chosen scheme in words, for when its suggestions cannot be worked out. */
export function schemeText(scheme: CampaignScheme): string {
  return `${SCHEME_LABELS[scheme.key]}: ${scheme.runs_per_week} runs a week, up to ${kmText(scheme.peak_weekly_meters)}, ${hardText(scheme)}`
}
