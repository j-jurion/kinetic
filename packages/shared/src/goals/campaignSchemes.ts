// Suggested schemes for a campaign, shared by the web and mobile apps: different ways to train
// from now to the main goal's race, each played out week by week and projected to race day
// (fitnessProjection.ts), so the runner sees which ones get to the target.
//
// With a projection, the schemes come from a search: many build-ups (peak weekly distance and
// weekly rise) are played out, those past the safety limits (schemeRisk) are dropped, and each
// left is weighed on what it costs (the distance it asks in total) against what it gives (the
// projected finish). The three schemes are points on that trade-off:
//
// - Ambitious (key with_margin): the fastest build-up within the limits.
// - Committed (key balanced): the least training that gets COMMITTED_SHARE of what Ambitious
//   gains over the lightest build-up: past it, more training pays off little.
// - Steady (key just_enough): with a target, the least training with a STEADY_CHANCE chance of
//   making it; else (or when that is not lighter than Committed) the least training that gets
//   STEADY_SHARE of the gain.
//
// When the projection barely moves with the training, the three spread over the cost instead.
// Without a projection (no efforts), or when only Committed is needed (quick), they follow the
// distance: Committed the usual peak for it, Ambitious more, Steady less.
//
// Runs a week and hard sessions follow the scheme (SCHEME_PRESETS): the projection only sees
// the distance, so they are not part of the search.
//
// The keys are stored with a campaign's chosen scheme, so they keep their first names.
//
// The schemes keep the campaign's dates and phases; the one chosen is stored on the campaign
// (CampaignScheme) and the weekly suggestions follow it.

import { campaignPeriod, campaignWeekOf, campaignWeekStart, goalDayText } from './goals'
import { campaignPhases } from './campaignTools'
import type { PhaseName } from './campaignTools'
import { backtest, calibrate, performanceHistory, projectFinish, projectionVerdict, targetChance } from './fitnessProjection'
import type { Backtest, Calibration, Projection, ProjectionVerdict } from './fitnessProjection'
import type { PredictionMethod } from './predictionMethods'
import { parseDate, parseDateInput } from '../format/format'
import { formatTimeInput } from '../format/time'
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
import { addDays, dayKey, mondayOf, startOfDay, weeksBetween } from '../training/training'
import type { BestEffortRow, Campaign, CampaignScheme, Goal, TrainingActivity } from '../core/types'

export type SchemeKey = CampaignScheme['key']

export const SCHEME_LABELS: Record<SchemeKey, string> = {
  just_enough: 'Steady',
  balanced: 'Committed',
  with_margin: 'Ambitious',
}

/** A colour per scheme, light to demanding: green, orange, red. */
export const SCHEME_COLORS: Record<SchemeKey, string> = {
  just_enough: '#16a34a',
  balanced: '#f97316',
  with_margin: '#dc2626',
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
/** The weekly rises the search tries; the last is the most any scheme plans (MAX_RAMP). */
export const SEARCH_RAMPS = [0.05, 0.07, 0.1]
/** Committed gets this share of what the fastest build-up gains over the lightest. */
export const COMMITTED_SHARE = 0.75
/** Steady's chance of the target, or else its share of the gain. */
export const STEADY_CHANCE = 0.5
export const STEADY_SHARE = 0.4
/** Below this gain (in seconds) the projection barely follows the training: the schemes spread over the cost. */
export const MIN_SEARCH_GAIN = 30

// ── Safety limits ────────────────────────────────────────────────────────────

/** The most a week may weigh against the 4 weeks before it (acute:chronic workload ratio). */
export const MAX_LOAD_RATIO = 1.5
/** From this ratio a week is a jump worth a warning. */
export const CAUTION_LOAD_RATIO = 1.3
/** The fastest weekly rise a scheme may plan. */
export const MAX_RAMP = 0.1

export interface SchemeRisk {
  /** The highest of a week's distance against the average of the 4 weeks before it. */
  loadRatio: number
  /** The week it happens in. */
  loadRatioWeek: number
  /** The peak against the most the runner ever ran in 4 weeks; null without any running. */
  peakVsMost: number | null
  ramp: number
}

/**
 * How hard a scheme's weeks push: each week against the 4 before it (the running of the weeks
 * before today, `history`, oldest first, then the planned weeks), and the peak against the
 * most ever run. Weeks before count at least MIN_WEEK_METERS, so a start from nothing is not
 * an endless jump.
 */
export function schemeRisk(weeks: SchemeWeek[], history: number[], most: number, ramp: number): SchemeRisk {
  const series = [...history, ...weeks.map((w) => w.meters)]
  let loadRatio = 0
  let loadRatioWeek = weeks[0]?.week ?? 1
  weeks.forEach((w, i) => {
    const at = history.length + i
    const before = series.slice(Math.max(0, at - 4), at)
    const chronic = Math.max(MIN_WEEK_METERS, before.length ? before.reduce((a, b) => a + b, 0) / before.length : 0)
    const ratio = w.meters / chronic
    if (ratio > loadRatio) {
      loadRatio = ratio
      loadRatioWeek = w.week
    }
  })
  const peak = Math.max(0, ...weeks.map((w) => w.meters))
  return { loadRatio, loadRatioWeek, peakVsMost: most > 0 ? peak / most : null, ramp }
}

/** Whether a scheme stays within the safety limits. */
export const withinLimits = (risk: SchemeRisk) =>
  risk.loadRatio <= MAX_LOAD_RATIO && risk.ramp <= MAX_RAMP + 1e-9 && (risk.peakVsMost === null || risk.peakVsMost <= MARGIN_HISTORY_CAP + 1e-9)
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

/** A week of the history counts at most this multiple of the typical (median) week, so a race week does not make a jump look small. */
const HISTORY_OUTLIER = 1.5

/**
 * The weeks before a plan as its safety cap sees them: each at most HISTORY_OUTLIER times the
 * median week (at least MIN_WEEK_METERS).
 */
export function cappedHistory(history: number[]): number[] {
  const sorted = [...history].sort((a, b) => a - b)
  const n = sorted.length
  const median = n ? (n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2) : 0
  const cap = Math.max(MIN_WEEK_METERS, median * HISTORY_OUTLIER)
  return history.map((m) => Math.min(m, cap))
}

/**
 * A scheme's weeks from `fromWeek` (1-based) through race week, starting from `level` metres a
 * week: base and build weeks ramp up to the peak (every LIGHT_WEEK_EVERY-th week lighter),
 * peak weeks hold, and the taper comes down from the volume before it, as the weekly
 * suggestions do. With the running of the weeks before (`history`, oldest first) no week goes
 * past CAUTION_LOAD_RATIO times the 4 weeks before it (those of the history as cappedHistory
 * sees them): after a quiet spell the build-up eases back in.
 */
export function schemeWeeks(
  scheme: CampaignScheme,
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  main: Pick<Goal, 'distance_meters'>,
  level: number,
  fromWeek = 1,
  history: number[] | null = null,
): SchemeWeek[] {
  const before = history ? cappedHistory(history) : []
  /** The most the next week may be after `planned`: CAUTION_LOAD_RATIO times the 4 weeks before it. */
  const capAfter = (planned: number[]) => {
    if (!history) return Infinity
    const last = [...before, ...planned].slice(-4)
    return CAUTION_LOAD_RATIO * Math.max(MIN_WEEK_METERS, last.length ? last.reduce((a, b) => a + b, 0) / last.length : 0)
  }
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
    if (phase !== 'Taper') {
      const cap = capAfter(weeks.map((w) => w.meters))
      if (meters > cap) {
        meters = cap
        if (!light) current = cap
      }
    }
    const hard = phase === 'Build' ? scheme.hard_build : phase === 'Peak' ? scheme.hard_peak : phase === 'Taper' ? 1 : 0
    weeks.push({
      week,
      start: campaignWeekStart(campaign, week),
      phase,
      meters,
      longMeters: week === total ? raceMeters : longRunMeters(meters, phase, raceMeters),
      hard: Math.min(hard, scheme.runs_per_week - 1),
      light,
    })
  }
  return weeks
}

/** A finished week of the campaign: its phase and the running done in it. */
export type DoneWeek = Pick<SchemeWeek, 'week' | 'phase' | 'meters'>

/** The campaign's weeks before `fromWeek`, with what was run in them. */
export function doneWeeks(
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  main: Pick<Goal, 'distance_meters'>,
  activities: TrainingActivity[],
  fromWeek: number,
): DoneWeek[] {
  const weeks = campaignPhases(campaign, main).flatMap((p): DoneWeek[] =>
    Array.from({ length: Math.max(0, Math.min(p.lastWeek, fromWeek - 1) - p.firstWeek + 1) }, (_, i) => ({ week: p.firstWeek + i, phase: p.name, meters: 0 })),
  )
  if (!weeks.length) return weeks
  for (const a of activities) {
    if ((a.sport !== 'running' && a.sport !== 'trail_running') || !a.distance_meters) continue
    const d = parseDate(a.date)
    const week = d && weeks.find((w) => w.week === campaignWeekOf(campaign, d))
    if (week) week.meters += a.distance_meters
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
  /** All the running it plans from now to race day: what it costs. */
  totalMeters: number
  /** How hard it pushes, against the safety limits. */
  risk: SchemeRisk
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
  /** The campaign's weeks before the schemes start, as they were run. */
  done: DoneWeek[]
  /** The campaign week it is now, or null before the campaign starts. */
  currentWeek: number | null
  /** Running per week lately, which the schemes start from. */
  baselineMeters: number
  /** Whether the schemes come from the search (else they follow the distance). */
  searched: boolean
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
  /** How speed follows fitness, when already worked out (suggestCampaignLength tries many lengths). */
  model?: { calibration: Calibration | null; backtest: Backtest | null }
  /** Only Balanced and With margin, without searching for Just enough. */
  quick?: boolean
  /** Tanda's effect on Personal Riegel and VDOT (fitnessProjection.ts). */
  tanda?: boolean
  /** How the finish times are predicted; Personal Riegel by default. */
  method?: PredictionMethod
}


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
  const fromWeek = Math.max(1, campaignWeekOf(campaign, today))
  const history = runningHistory(activities, today)
  const baselineMeters = history.reduce((s, w) => s + w.meters, 0) / HISTORY_WEEKS
  const runDays = history.map((w) => w.days).filter((d) => d > 0).sort((a, b) => a - b)
  const done = doneWeeks(campaign, goal, activities, fromWeek)
  const thisWeek = campaignWeekOf(campaign, today)
  const currentWeek = thisWeek >= 1 ? thisWeek : null
  const usualRuns = runDays.length ? runDays[Math.floor(runDays.length / 2)] : MIN_RUNS
  const most = mostWeeklyRunning(activities)
  const recentWeeks = history.map((w) => w.meters)

  // The history says how speed follows fitness: work it out once for every scheme
  const efforts = options.efforts ?? []
  const points = efforts.length && !options.model ? performanceHistory(activities, options.maxHr ?? null, today) : []
  const calibration = options.model ? options.model.calibration : efforts.length ? calibrate(points) : null
  const test = options.model ? options.model.backtest : efforts.length ? backtest(points) : null

  const evaluate = (scheme: CampaignScheme): SuggestedScheme => {
    const weeks = schemeWeeks(scheme, campaign, goal, baselineMeters, fromWeek, recentWeeks)
    const peakWeek = weeks.reduce<SchemeWeek | null>((best, w) => (w.phase !== 'Taper' && (!best || w.meters > best.meters) ? w : best), null)
    // Planned running per week from today: the weeks before the campaign keep today's level
    const planned: number[] = []
    for (let day = today; day < raceDay; day = addDays(day, 7)) {
      const week = campaignWeekOf(campaign, day)
      planned.push(week < fromWeek ? Math.max(baselineMeters, MIN_WEEK_METERS) : (weeks[Math.min(week - fromWeek, weeks.length - 1)]?.meters ?? baselineMeters))
    }
    const projection =
      calibration && test
        ? projectFinish(goal, activities, efforts, raceDay, {
            today,
            plannedWeeklyMeters: planned,
            maxHr: options.maxHr,
            calibration,
            backtest: test,
            method: options.method,
            tanda: options.tanda,
          })
        : null
    const verdict = projection && goal.target_seconds ? projectionVerdict(projection, goal.target_seconds) : null
    const chance = projection && goal.target_seconds ? targetChance(projection, goal.target_seconds) : null
    const peakMeters = peakWeek?.meters ?? baselineMeters
    const risk = schemeRisk(weeks, recentWeeks, most, scheme.ramp)
    const notes: string[] = []
    if (scheme.ramp > STEEP_RAMP) notes.push(`Steep: up to ${Math.round(scheme.ramp * 100)}% more a week. Back off when you feel worn.`)
    if (risk.loadRatio > CAUTION_LOAD_RATIO) {
      notes.push(`Week ${risk.loadRatioWeek} is ${risk.loadRatio.toFixed(1)}× the 4 weeks before it: a jump that raises the risk of injury.`)
    }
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
      totalMeters: weeks.reduce((sum, w) => sum + w.meters, 0),
      risk,
      longestRun: Math.max(0, ...weeks.filter((w) => w.week !== weeks[weeks.length - 1].week).map((w) => w.longMeters)),
      projection,
      verdict,
      chance,
      notes,
    }
  }

  const build = (key: SchemeKey, peak: number, ramp = SCHEME_PRESETS[key].ramp): SuggestedScheme => {
    const preset = SCHEME_PRESETS[key]
    return evaluate({
      key,
      runs_per_week: Math.min(MAX_RUNS, Math.max(MIN_RUNS, usualRuns + preset.extraRuns, Math.ceil(peak / MAX_RUN_METERS))),
      peak_weekly_meters: Math.round(peak / 500) * 500,
      ramp,
      hard_build: preset.hard_build,
      hard_peak: preset.hard_peak,
    })
  }
  const as = (key: SchemeKey, s: SuggestedScheme) => build(key, s.scheme.peak_weekly_meters, s.scheme.ramp)

  // The distance asks for a peak; the runner's own history says how far it can go
  const ground = Math.max(most, baselineMeters, MIN_WEEK_METERS)
  const usualPeak = Math.min(balancedPeak(raceMeters), ground * BALANCED_HISTORY_CAP)
  const topPeak = Math.min(110000, balancedPeak(raceMeters) * MARGIN_FACTOR, ground * MARGIN_HISTORY_CAP)
  const target = goal.target_seconds
  const unlikely = (s: SuggestedScheme) => (target && s.verdict === 'unlikely' ? s.projection!.seconds : null)

  const picked = options.quick || !calibration || !test ? null : searchSchemes(searchCandidates(build, baselineMeters, topPeak), target)
  if (!picked) {
    // By the distance: Committed the usual peak, Ambitious more, Steady less
    const balanced = build('balanced', usualPeak)
    const margin = build('with_margin', topPeak)
    const steady = options.quick ? null : build('just_enough', balanced.scheme.peak_weekly_meters * LIGHTER_FACTOR)
    return {
      kind: 'schemes',
      schemes: [steady, balanced, margin].filter((x): x is SuggestedScheme => x !== null),
      chosen: options.chosen ? evaluate(options.chosen) : null,
      done,
      currentWeek,
      baselineMeters,
      searched: false,
      realisticSeconds: unlikely(margin),
      calibration,
      backtest: test,
    }
  }

  const [steady, committed, ambitious] = [as('just_enough', picked[0]), as('balanced', picked[1]), as('with_margin', picked[2])]
  return {
    kind: 'schemes',
    schemes: [steady, committed, ambitious],
    chosen: options.chosen ? evaluate(options.chosen) : null,
    done,
    currentWeek,
    baselineMeters,
    searched: true,
    realisticSeconds: unlikely(ambitious),
    calibration,
    backtest: test,
  }
}

/**
 * The build-ups the search weighs: every peak from today's level up to `top` (in SEARCH_STEP
 * steps) with every rise of SEARCH_RAMPS. Peaks that cannot be reached in time give the same
 * weeks as a lower one: only the lowest such peak stays.
 */
function searchCandidates(
  build: (key: SchemeKey, peak: number, ramp: number) => SuggestedScheme,
  level: number,
  top: number,
): SuggestedScheme[] {
  const lowest = Math.max(MIN_WEEK_METERS, Math.min(level, top))
  const seen = new Set<string>()
  const candidates: SuggestedScheme[] = []
  for (const ramp of SEARCH_RAMPS) {
    for (let peak = lowest; peak <= top + 1; peak += SEARCH_STEP) {
      const candidate = build('balanced', Math.min(peak, top), ramp)
      const key = candidate.weeks.map((w) => Math.round(w.meters / 100)).join(',')
      if (seen.has(key)) continue
      seen.add(key)
      candidates.push(candidate)
    }
  }
  return candidates
}

/**
 * Steady, Committed and Ambitious among the candidates, as the head of the file describes:
 * points on the trade-off between the running a build-up asks (totalMeters) and its projected
 * finish, within the safety limits (all candidates when none is). Null when no candidate
 * could be projected.
 */
export function searchSchemes(candidates: SuggestedScheme[], target: number | null): [SuggestedScheme, SuggestedScheme, SuggestedScheme] | null {
  const projected = candidates.filter((c) => c.projection)
  const safe = projected.filter((c) => withinLimits(c.risk))
  const pool = safe.length ? safe : projected
  if (!pool.length) return null
  const byCost = [...pool].sort((a, b) => a.totalMeters - b.totalMeters)
  const lightest = byCost[0]
  const fastest = pool.reduce((best, c) => (c.projection!.seconds < best.projection!.seconds - 1e-6 ? c : best), lightest)
  const gain = lightest.projection!.seconds - fastest.projection!.seconds
  const cheapest = (ok: (c: SuggestedScheme) => boolean) => byCost.find(ok) ?? null

  if (gain < MIN_SEARCH_GAIN) {
    // Training barely moves the projection: the lightest, the middle and the most running
    const most = byCost[byCost.length - 1]
    const middle = (lightest.totalMeters + most.totalMeters) / 2
    const between = byCost.reduce((best, c) => (Math.abs(c.totalMeters - middle) < Math.abs(best.totalMeters - middle) ? c : best), lightest)
    return [lightest, between, most]
  }
  const gets = (share: number) => (c: SuggestedScheme) => c.projection!.seconds <= lightest.projection!.seconds - share * gain + 1e-6
  let committed = cheapest(gets(COMMITTED_SHARE)) ?? fastest
  if (committed === fastest) {
    // Ambitious gains nothing over Committed: Committed the build-up halfway
    committed = cheapest((c) => gets(COMMITTED_SHARE / 2)(c) && c.totalMeters < fastest.totalMeters) ?? committed
  }
  const lighter = (c: SuggestedScheme) => c.totalMeters < committed.totalMeters
  const byChance = target ? cheapest((c) => (c.chance ?? 0) >= STEADY_CHANCE && lighter(c)) : null
  const steady = byChance ?? cheapest((c) => gets(STEADY_SHARE)(c) && lighter(c)) ?? (lighter(lightest) ? lightest : committed)
  return [steady, committed, fastest]
}

/**
 * How far a projection may be off, in short: "±13 min", half its 80% range (low to high),
 * "±40 s" under a minute.
 */
export function rangeText(p: Pick<Projection, 'low' | 'high'>): string {
  const half = (p.high - p.low) / 2
  return half < 60 ? `±${Math.round(half)} s` : `±${Math.round(half / 60)} min`
}

/** What the ± next to a projected time means, for under the cards. */
export const RANGE_TEXT = '± is the range race day falls in 8 times out of 10, from how far projections like these were off in your history.'

/** How the searched schemes were picked, for under the cards. */
export const SEARCH_TEXT =
  'Ambitious is the fastest build-up within safe limits (no week over 1.5× the 4 before it, at most 10% more a week, at most 1.5× the most you ever ran); Committed gets most of its gain on less running; Steady is the least running with a fair chance.'

/** "1 hard session a week, 2 at the peak" */
export function hardText(scheme: Pick<CampaignScheme, 'hard_build' | 'hard_peak'>): string {
  const n = (k: number) => `${k} hard session${k === 1 ? '' : 's'}`
  return scheme.hard_build === scheme.hard_peak
    ? `${n(scheme.hard_build)} a week from the build on`
    : `${n(scheme.hard_build)} a week, ${scheme.hard_peak} at the peak`
}

/** "62%": a chance, never shown as 0% or 100%. */
export const chanceText = (chance: number) => `${Math.round(Math.min(0.99, Math.max(0.01, chance)) * 100)}%`

/** "1:47:10 – 1:43:05": the finish projected on Steady to that on Ambitious; one time when they agree. */
export function timeRangeText(o: { steady: Pick<LengthOutcome, 'seconds'>; ambitious: Pick<LengthOutcome, 'seconds'> }): string {
  const [a, b] = [formatTimeInput(Math.round(o.steady.seconds)), formatTimeInput(Math.round(o.ambitious.seconds))]
  return a === b ? a : `${a} – ${b}`
}

/** "40–75%": the chance of the target on Steady to that on Ambitious; one figure when they agree. */
export function chanceRangeText(o: { steady: Pick<LengthOutcome, 'chance'>; ambitious: Pick<LengthOutcome, 'chance'> }): string {
  const [a, b] = [chanceText(o.steady.chance ?? 0), chanceText(o.ambitious.chance ?? 0)]
  return a === b ? a : `${a.slice(0, -1)}–${b}`
}

/**
 * The schemes to show, each kind once: the suggestions, with the chosen scheme in the place of
 * the suggestion of its kind. The suggestions are worked out anew from your latest running, so
 * that one drifts away from the scheme as it was chosen.
 */
export function schemeCards({ schemes, chosen }: Pick<SchemeSuggestions, 'schemes' | 'chosen'>): SuggestedScheme[] {
  if (!chosen) return schemes
  if (!schemes.some((s) => s.scheme.key === chosen.scheme.key)) return [chosen, ...schemes]
  return schemes.map((s) => (s.scheme.key === chosen.scheme.key ? chosen : s))
}

/** A chosen scheme in words, for when its suggestions cannot be worked out. */
export function schemeText(scheme: CampaignScheme): string {
  return `${SCHEME_LABELS[scheme.key]}: ${scheme.runs_per_week} runs a week, up to ${kmText(scheme.peak_weekly_meters)}, ${hardText(scheme)}`
}

// ── Campaign length ──────────────────────────────────────────────────────────

/** The usual and the shortest sensible build-up for a race distance, in weeks. */
export function usualCampaignWeeks(raceMeters: number): { usual: number; least: number } {
  if (raceMeters <= 5500) return { usual: 8, least: 6 }
  if (raceMeters <= 11000) return { usual: 10, least: 8 }
  if (raceMeters <= 22000) return { usual: 12, least: 10 }
  if (raceMeters <= 43000) return { usual: 16, least: 12 }
  return { usual: 20, least: 16 }
}

/** More weeks are only suggested for at least this much more chance of making the target. */
const WORTHWHILE_CHANCE = 0.05
/** The longest campaign suggested. */
export const MAX_CAMPAIGN_WEEKS = 24
/** The longer choice runs this many weeks more than the suggested one. */
const LONGER_WEEKS = 4
/** Lengths offered without a dated running race to tune them to: up to the goal's date, or from this week on without one. */
export const PLAIN_CAMPAIGN_WEEKS = [8, 12, 16]

export type LengthKey = 'shorter' | 'suggested' | 'longer'

export const LENGTH_LABELS: Record<LengthKey, string> = {
  shorter: 'Compact',
  suggested: 'Standard',
  longer: 'Gradual',
}

/** A scheme played out over a length: its projected finish and chance of the target. */
export interface LengthOutcome {
  seconds: number
  chance: number | null
  verdict: ProjectionVerdict | null
}

/** One length to choose for a new campaign. */
export interface LengthChoice {
  key: LengthKey
  label: string
  weeks: number
  start: Date
  end: Date
  /** What it means, in a sentence. */
  text: string
  /**
   * The campaign's schemes (the same search as on its page) played out over this length, lightest
   * to most demanding; null without a target or a projection.
   */
  schemes: { steady: LengthOutcome; committed: LengthOutcome; ambitious: LengthOutcome } | null
}

export interface CampaignLength {
  /** Shortest first; the suggested one among them. Fewer than three when time is short. */
  choices: LengthChoice[]
  suggested: LengthChoice
  /** Why the suggested length, in a sentence. */
  reason: string
  /** Tuned to a dated running race (else plain lengths: up to the goal's date, or from this week without one). */
  tailored: boolean
}

/** Weeks of steady ramping (with lighter weeks) to go from one weekly distance to another. */
function rampWeeks(from: number, to: number, ramp: number): number {
  if (to <= from) return 0
  const steps = Math.ceil(Math.log(to / from) / Math.log(1 + ramp))
  return steps + Math.floor(steps / (LIGHT_WEEK_EVERY - 1))
}

/** Three plain lengths from this week's Monday, for a campaign towards no date. */
function plainLengths(today: Date, main: Goal | null): CampaignLength {
  const monday = mondayOf(today)
  const choices = PLAIN_CAMPAIGN_WEEKS.map((weeks, i): LengthChoice => {
    const key: LengthKey = i === 0 ? 'shorter' : i === 1 ? 'suggested' : 'longer'
    return {
      key,
      label: LENGTH_LABELS[key],
      weeks,
      start: monday,
      end: addDays(monday, weeks * 7 - 1),
      text: key === 'shorter' ? 'A short block with one clear focus.' : key === 'suggested' ? 'Room for a base, a build and a lighter week now and then.' : 'A long, gradual block.',
      schemes: null,
    }
  })
  const why = !main
    ? 'Pick a goal to tune the length to it.'
    : `${main.name} has no ${main.kind === 'pr' ? 'deadline' : 'date'} yet, so these are plain lengths from this week.`
  return { choices, suggested: choices[1], reason: why, tailored: false }
}

/** Two lengths on one side of the suggested one: tell them apart. */
function relabelDoubles(choices: LengthChoice[]): void {
  const shorter = choices.filter((c) => c.key === 'shorter')
  if (shorter.length > 1) shorter[0].label = 'Sharp'
  const longer = choices.filter((c) => c.key === 'longer')
  if (longer.length > 1) longer[longer.length - 1].label = 'Unhurried'
}

/**
 * Plain lengths up to a dated goal there is no build-up to tune for (another sport, or no
 * distance): all end on its date and start on a Monday, this week's at the earliest.
 */
function plainLengthsUntil(end: Date, today: Date, goal: Goal): CampaignLength {
  const available = weeksBetween(mondayOf(today), mondayOf(end)) + 1
  const weeks = Math.min(PLAIN_CAMPAIGN_WEEKS[1], available)
  const lengths = new Set(PLAIN_CAMPAIGN_WEEKS.map((w) => Math.min(w, available)))
  // Little time left: shorter ones instead
  for (const extra of [weeks - 2, weeks - 4, weeks - 1]) {
    if (lengths.size < 3 && extra >= 1) lengths.add(extra)
  }
  const reason =
    available < PLAIN_CAMPAIGN_WEEKS[0]
      ? `Only ${available} week${available === 1 ? '' : 's'} left before ${goal.name}.`
      : `${goal.name} is not a running race or PR over a distance, so these are plain lengths up to ${goalDayText(goal)}.`
  const choices = [...lengths]
    .sort((a, b) => a - b)
    .map((w): LengthChoice => {
      const key: LengthKey = w === weeks ? 'suggested' : w < weeks ? 'shorter' : 'longer'
      const apart = Math.abs(w - weeks)
      const apartText = `${apart} week${apart === 1 ? '' : 's'}`
      const text = key === 'suggested' ? reason : key === 'shorter' ? `Starts ${apartText} later.` : `${apartText} more to build up gradually.`
      return { key, label: LENGTH_LABELS[key], weeks: w, start: addDays(mondayOf(end), -(w - 1) * 7), end, text, schemes: null }
    })
  relabelDoubles(choices)
  return { choices, suggested: choices.find((c) => c.key === 'suggested')!, reason, tailored: false }
}

/**
 * Lengths to choose from for a new campaign, before it is made, shortest first.
 *
 * Towards a dated running race or PR the campaign ends on race day (the deadline), and the suggested length is the
 * usual build-up for the distance, longer when the running of late is far below the peak the
 * distance asks; with a target, the shortest length from there whose Committed scheme is on
 * track for it (or, when none is, no longer than extra weeks still raise the chance). Next to
 * it: the least the distance takes, and a few weeks more (as far as there is time), each with
 * its Steady, Committed and Ambitious schemes played out to race day. Any other dated goal
 * (another sport, no distance): plain lengths that end on its date. Without a date: plain
 * lengths from this week. Null once the goal's date has passed.
 */
export function suggestCampaignLength(
  main: Goal | null,
  activities: TrainingActivity[],
  options: Omit<SchemeOptions, 'chosen' | 'model' | 'quick'> = {},
): CampaignLength | null {
  const today = startOfDay(options.today ?? new Date())
  if (!main?.date) return plainLengths(today, main)
  const raceDay = parseDate(main.date)
  if (!raceDay || startOfDay(raceDay) < today) return null
  const goal = main
  const end = startOfDay(raceDay)
  if (!canSuggest(goal)) return plainLengthsUntil(end, today, goal)
  const raceMeters = goal.distance_meters!
  // Campaigns start on a Monday, so race week (Monday to race day) is the last of `weeks`
  const startFor = (weeks: number) => addDays(mondayOf(end), -(weeks - 1) * 7)
  // The weeks there are: the campaign may start in the current week, not before it
  const available = weeksBetween(mondayOf(today), mondayOf(end)) + 1
  const last = Math.min(MAX_CAMPAIGN_WEEKS, available)
  const { usual, least } = usualCampaignWeeks(raceMeters)

  // Ground to make up: from the running of late to the peak Balanced would reach (within reach of
  // the most ever run), so a comeback after a quiet spell gets more weeks
  const baseline = Math.max(runningHistory(activities, today).reduce((s, w) => s + w.meters, 0) / HISTORY_WEEKS, MIN_WEEK_METERS)
  const peak = Math.min(balancedPeak(raceMeters), Math.max(mostWeeklyRunning(activities), baseline) * BALANCED_HISTORY_CAP)
  const phases = campaignPhases({ start_date: dayKey(startFor(usual)), end_date: dayKey(end) }, goal)
  const after = phases.filter((p) => p.name === 'Peak' || p.name === 'Taper').reduce((s, p) => s + p.lastWeek - p.firstWeek + 1, 0)
  const needed = rampWeeks(baseline, peak, SCHEME_PRESETS.balanced.ramp) + after
  const preferred = Math.min(MAX_CAMPAIGN_WEEKS, Math.max(usual, needed), last)
  const usualText = needed > usual ? 'Time to build up your running' : 'The usual build-up for the distance'

  // With a target: the schemes played out over a length, as the campaign page will show them,
  // worked out once per length. The length is chosen on Committed.
  const target = goal.target_seconds
  const efforts = options.efforts ?? []
  type Outcomes = NonNullable<LengthChoice['schemes']>
  let outcomes: (weeks: number) => Outcomes | null = () => null
  if (target && efforts.length) {
    const points = performanceHistory(activities, options.maxHr ?? null, today)
    const model = { calibration: calibrate(points), backtest: backtest(points) }
    const cache = new Map<number, Outcomes | null>()
    const outcome = (s: SuggestedScheme | undefined): LengthOutcome | null =>
      s?.projection ? { seconds: s.projection.seconds, chance: s.chance, verdict: s.verdict } : null
    outcomes = (weeks) => {
      if (!cache.has(weeks)) {
        const campaign = { start_date: dayKey(startFor(weeks)), end_date: dayKey(end), goals: [goal] }
        const schemes = suggestSchemes(campaign, goal, activities, { ...options, model })?.schemes ?? []
        const [steady, committed, ambitious] = ['just_enough', 'balanced', 'with_margin'].map((k) => outcome(schemes.find((x) => x.scheme.key === k)))
        cache.set(weeks, steady && committed && ambitious ? { steady, committed, ambitious } : null)
      }
      return cache.get(weeks)!
    }
  }
  const project = (weeks: number) => outcomes(weeks)?.committed ?? { seconds: null, chance: null, verdict: null }
  const goalText = target ? formatTimeInput(target) : ''
  const projected = (weeks: number) => outcomes(weeks) !== null

  // The suggested length
  let weeks = preferred
  let reason: string
  if (available < least) {
    weeks = available
    reason = `Only ${available} week${available === 1 ? '' : 's'} left before ${goal.name}: less than the ${least} a build-up for the distance takes at least.`
  } else if (!projected(preferred)) {
    reason =
      preferred === available && preferred < Math.max(usual, needed)
        ? `All the time left before ${goal.name}.`
        : needed > usual
          ? `Time to build from ${kmText(baseline)} a week to about ${kmText(peak)}, then peak and taper.`
          : 'The usual build-up for the distance.'
  } else {
    const longer: number[] = []
    for (let w = preferred; w <= last; w += 2) longer.push(w)
    if (longer[longer.length - 1] !== last) longer.push(last)
    const onTrack = longer.find((w) => project(w).verdict === 'on_track')
    if (onTrack !== undefined) {
      weeks = onTrack
      reason = onTrack === preferred ? `${usualText}, and on track for ${goalText}.` : `Shorter is not on track for ${goalText} yet.`
    } else {
      const most = Math.max(...longer.map((w) => project(w).chance ?? 0))
      weeks = longer.find((w) => (project(w).chance ?? 0) >= most - WORTHWHILE_CHANCE) ?? preferred
      reason = weeks > preferred ? 'A little longer than usual, as the extra time still helps.' : `${usualText}; a longer campaign hardly helps.`
    }
  }
  if (available >= least && projected(weeks)) {
    const o = outcomes(weeks)!
    const p = o.committed
    reason += ` From Steady to Ambitious, ${timeRangeText(o)} is projected on ${goalDayText(goal)}, with a ${chanceRangeText(o)} chance of ${goalText}${p.verdict === 'on_track' ? '' : `: ${p.verdict === 'unlikely' ? 'unlikely' : 'a stretch'} on Committed`}.`
  }

  // Around it: the least the distance takes, and a few weeks more, as far as there is time
  const lengths = new Set<number>([weeks])
  const lowest = Math.min(least, last)
  if (lowest < weeks) lengths.add(lowest)
  if (weeks < last) lengths.add(Math.min(last, weeks + LONGER_WEEKS))
  // Room on one side only: two on the other
  for (const extra of [weeks - 2, weeks + 2, weeks - 4, weeks - 1, weeks + 1]) {
    if (lengths.size >= 3) break
    if (extra >= Math.min(least, last) - 2 && extra >= 1 && extra <= last) lengths.add(extra)
  }
  const sorted = [...lengths].sort((a, b) => a - b)
  const choices = sorted.map((w): LengthChoice => {
    const key: LengthKey = w === weeks ? 'suggested' : w < weeks ? 'shorter' : 'longer'
    const text =
      key === 'suggested'
        ? reason
        : key === 'shorter'
          ? w < least
            ? 'Less than the distance takes: a short, sharp build-up.'
            : `Starts ${weeks - w} week${weeks - w === 1 ? '' : 's'} later${w === least ? ': the least the distance takes' : ''}.`
          : `${w - weeks} week${w - weeks === 1 ? '' : 's'} more to build up gradually${w === available ? ': all the time there is' : ''}.`
    return { key, label: LENGTH_LABELS[key], weeks: w, start: startFor(w), end, text, schemes: outcomes(w) }
  })
  relabelDoubles(choices)
  return { choices, suggested: choices.find((c) => c.key === 'suggested')!, reason, tailored: true }
}

/** The card next to the lengths for picking the first day by hand. */
export const OWN_LENGTH_LABEL = 'Your own'

/** Weeks from a first to a last day as the form holds them (dd-mm-yyyy), or null when they do not make a period. */
export function formWeeks(start: string, end: string): number | null {
  const a = parseDate(parseDateInput(start))
  const b = parseDate(parseDateInput(end))
  if (!a || !b || b < a) return null
  // Monday-to-Sunday weeks, as the campaign counts them
  return Math.max(1, weeksBetween(mondayOf(a), mondayOf(b)) + 1)
}

/**
 * The choice a pick stands for once the choices change (another goal): the same length of the
 * same kind, else the same kind, else the suggested one.
 */
export function pickedLength(length: CampaignLength, pick: Pick<LengthChoice, 'key' | 'weeks'> | null): LengthChoice {
  if (!pick) return length.suggested
  return (
    length.choices.find((c) => c.key === pick.key && c.weeks === pick.weeks) ??
    length.choices.find((c) => c.key === pick.key) ??
    length.suggested
  )
}
