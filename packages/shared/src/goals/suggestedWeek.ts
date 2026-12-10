// Suggested running sessions for the current week of a campaign, shared by the web and mobile
// apps. Rule-based and computed from what is already known (the campaign's phase, the main
// goal's race pace, the recent running and the form), so nothing is stored: the suggestions
// follow the training as it happens, and runs done this week tick their session off.

import { formatTimeInput } from '../format/time'
import { formatDuration, parseDate } from '../format/format'
import { campaignPeriod, mainGoal } from './goals'
import { campaignPhases, phaseOn, predictToday } from './campaignTools'
import { methodFor } from './predictionMethods'
import type { PredictionMethod } from './predictionMethods'
import type { PhaseName } from './campaignTools'
import { RIEGEL_EXPONENT } from '../training/performance'
import { addDays, dayKey, fitnessSeries, formBand, startOfDay } from '../training/training'
import type { BestEffortRow, Campaign, CampaignScheme, Goal, TrainingActivity } from '../core/types'

/** Weeks of running before this one that the volume and the number of runs come from. */
export const HISTORY_WEEKS = 4
/** Weekly distance rise in base and build weeks: below the ramp rate that counts as steep. */
export const BASE_RAMP = 0.07
export const BUILD_RAMP = 0.05

/** A phase's weekly rise: the scheme's ramp in base weeks and 2 points less in build weeks. */
export function phaseRamp(phase: PhaseName, scheme: Pick<CampaignScheme, 'ramp'> | null): number {
  if (phase !== 'Base' && phase !== 'Build') return 0
  if (!scheme) return phase === 'Base' ? BASE_RAMP : BUILD_RAMP
  return phase === 'Base' ? scheme.ramp : Math.max(0.03, scheme.ramp - 0.02)
}

/** Next week's distance from a level: up by the ramp, but not past the scheme's peak (a level above it holds). */
export function rampedVolume(level: number, ramp: number, peak: number | null): number {
  if (peak === null) return level * (1 + ramp)
  return level >= peak ? level : Math.min(peak, level * (1 + ramp))
}
/** Every this many weeks a base or build week is lighter, to absorb the training. */
export const LIGHT_WEEK_EVERY = 4
export const LIGHT_WEEK_FACTOR = 0.8
/** Taper volume by weeks before race week: race week, the week before, two weeks before. */
export const TAPER_FACTORS = [0.5, 0.7, 0.85]
/** Weekly distance suggested without any running in the weeks before. */
export const MIN_WEEK_METERS = 15000
/** Runs per week, whatever the history says. */
export const MIN_RUNS = 3
export const MAX_RUNS = 6
/** Share of the week's distance that goes to the long run: more as race day comes closer. */
export const LONG_SHARE: Record<PhaseName, number> = { Base: 0.3, Build: 0.32, Peak: 0.35, Taper: 0.3 }
/** Warm-up plus cool-down around a hard session. */
const WARM_UP = 2000
const MIN_EASY = 4000
/** Pace assumed for distances when the goal has no pace: 5:30 /km. */
const FALLBACK_PACE = 330
/** Races up to this distance get interval work; longer ones race-pace runs. */
const SHORT_RACE = 10500

export type SessionType = 'easy' | 'long' | 'tempo' | 'intervals' | 'race_pace' | 'recovery' | 'shakeout' | 'race'

export const SESSION_LABELS: Record<SessionType, string> = {
  easy: 'Easy run',
  long: 'Long run',
  tempo: 'Tempo run',
  intervals: 'Intervals',
  race_pace: 'Race pace',
  recovery: 'Recovery run',
  shakeout: 'Shakeout',
  race: 'Race',
}

/** Hard sessions, which want an easy day between them. */
export const HARD_SESSIONS = new Set<SessionType>(['tempo', 'intervals', 'race_pace'])

/** Share of a session's planned distance a run must cover to tick it off. */
export const MATCH_SHARE: Record<SessionType, number> = {
  easy: 0.7,
  recovery: 0.7,
  shakeout: 0.7,
  long: 0.8,
  tempo: 0.8,
  intervals: 0.8,
  race_pace: 0.8,
  race: 0.9,
}

/** How runs tick off sessions, to show under them. */
export const MATCHING_TEXT =
  'A run ticks off a session when it covers at least 70% of an easy run, 80% of a long run or hard session, and for a hard ' +
  'session averages faster than easy pace (grade-adjusted on hills). Set a run\'s intensity to tempo or interval to tick off ' +
  'the matching hard session.'

export interface SessionDone {
  id: number
  name: string
  date: string
  meters: number
}

export interface SuggestedSession {
  type: SessionType
  title: string
  /** Planned distance, warm-up and cool-down included. */
  meters: number
  /** What to run: "8 km at 5:20–5:50 /km". */
  detail: string
  /** The least distance a run needs to tick it off (MATCH_SHARE of `meters`). */
  minMeters: number
  /** For a hard session with paces, the slowest average pace in s/km that ticks it off: the fast end of easy pace. */
  maxPace: number | null
  /** The run this week that did it, or null while still to do. */
  done: SessionDone | null
}

export interface SuggestedWeek {
  kind: 'week'
  /** 1-based campaign week, and its first day and the day after its last. */
  week: number
  start: Date
  end: Date
  phase: PhaseName
  /** Planned running distance this week: the sessions together. */
  plannedMeters: number
  /** Running distance done this week so far. */
  doneMeters: number
  /** Average weekly running distance of the HISTORY_WEEKS before. */
  baselineMeters: number
  sessions: SuggestedSession[]
  /** Runs this week that match no session. */
  extra: SessionDone[]
  /** Where the paces come from, or null without any (efforts in words instead). */
  paceSource: 'target' | 'prediction' | null
  /** Why the week looks the way it does. */
  notes: string[]
}

/** Suggestions cannot be made: why, to show instead. */
export interface NoSuggestions {
  kind: 'none'
  reason: string
}

const RUNNING = new Set(['running', 'trail_running'])

/** Whether a goal can lead suggested sessions: a running race or PR over a distance. */
export const canSuggest = (goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'> | null) =>
  !!goal && RUNNING.has(goal.sport) && !!goal.distance_meters

// ── Paces ────────────────────────────────────────────────────────────────────

/** Seconds per km. */
type Pace = number

/** "4:20–4:30 /km" */
export function paceRange(low: Pace, high: Pace): string {
  const text = (p: Pace) => formatTimeInput(Math.round(p))
  const a = text(Math.min(low, high))
  const b = text(Math.max(low, high))
  return a === b ? `${a} /km` : `${a}–${b} /km`
}

/** Training paces from a race pace, through Riegel's formula for the other distances. */
export function trainingPaces(racePace: Pace, raceMeters: number) {
  const at = (meters: number) => racePace * (meters / raceMeters) ** (RIEGEL_EXPONENT - 1)
  const marathon = at(42195)
  return {
    race: [racePace * 0.99, racePace * 1.01] as const,
    // Threshold: what could be raced for about an hour
    threshold: [at(15000) * 0.99, at(15000) * 1.02] as const,
    // VO2max work: 5 km race pace
    interval: [at(5000) * 0.98, at(5000) * 1.01] as const,
    easy: [marathon * 1.12, marathon * 1.25] as const,
    recovery: [marathon * 1.25, marathon * 1.35] as const,
  }
}

type Paces = ReturnType<typeof trainingPaces>

/** "11.5 km": distances in suggestions, to a tenth at most. */
export const kmText = (meters: number) => `${Number((meters / 1000).toFixed(1))} km`
const km = kmText
/** Rounded to half kilometres. */
const half = (meters: number) => Math.round(meters / 500) * 500

/** The long run of a week: a share of its distance, at least 8 km, at most 32 km and at most 1.1 × the race. */
export function longRunMeters(weekMeters: number, phase: PhaseName, raceMeters: number): number {
  const cap = Math.min(32000, Math.max(16000, raceMeters * 1.1))
  return half(Math.min(cap, Math.max(8000, weekMeters * LONG_SHARE[phase])))
}

// ── History ──────────────────────────────────────────────────────────────────

const isRunning = (a: Pick<TrainingActivity, 'sport'>) => RUNNING.has(a.sport)

/** Running distance and the days with a run, per week of the HISTORY_WEEKS before `start`. */
export function runningHistory(activities: TrainingActivity[], start: Date): { meters: number; days: number }[] {
  const weeks = Array.from({ length: HISTORY_WEEKS }, () => ({ meters: 0, days: new Set<string>() }))
  const from = addDays(start, -HISTORY_WEEKS * 7)
  for (const a of activities) {
    if (!isRunning(a)) continue
    const d = parseDate(a.date)
    if (!d || d < from || d >= start) continue
    const week = weeks[Math.floor((startOfDay(d).getTime() - from.getTime()) / (7 * 86400000))]
    if (!week) continue
    week.meters += a.distance_meters || 0
    week.days.add(dayKey(d))
  }
  return weeks.map((w) => ({ meters: w.meters, days: w.days.size }))
}

const average = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)

function median(xs: number[]): number {
  const sorted = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// ── The week ─────────────────────────────────────────────────────────────────

export interface SuggestOptions {
  /** Race pace in seconds per km when the goal has no target, e.g. from the predicted finish. */
  predictedSeconds?: number | null
  /** The campaign's chosen scheme: its runs, ramp, peak volume and hard sessions. */
  scheme?: CampaignScheme | null
  /** Activities taken out of the campaign: they do not tick a session off. */
  excludedIds?: Set<number>
  today?: Date
}

/**
 * The suggested running sessions for the current week of a campaign, a week being 7 days from
 * the campaign's first day:
 *
 * - The distance follows the phase: base weeks add BASE_RAMP and build weeks BUILD_RAMP to the
 *   average of the HISTORY_WEEKS before (every LIGHT_WEEK_EVERY-th week lighter), peak weeks
 *   hold it, and taper weeks come down from the volume before the taper (TAPER_FACTORS).
 * - The number of runs is the usual number of days with a run lately, MIN_RUNS to MAX_RUNS.
 * - Base is easy running with strides, build adds a tempo run, peak race-specific work
 *   (intervals for races up to 10 km, race-pace runs for longer ones), the taper keeps a short
 *   race-pace session, and race week is a shakeout and the race.
 * - Paces come from the main goal's target, or else the predicted finish time.
 * - When the form is overreaching, the hard sessions become recovery runs.
 * - Runs done this week tick off sessions: by their kind first, then by distance.
 *
 * Null when the campaign is not running now.
 */
export function suggestedWeek(
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  main: Goal | null,
  activities: TrainingActivity[],
  options: SuggestOptions = {},
): SuggestedWeek | NoSuggestions | null {
  const today = options.today ?? new Date()
  const period = campaignPeriod(campaign, today)
  if (period.state !== 'active') return null
  if (!canSuggest(main)) {
    return { kind: 'none', reason: 'Make a running race or PR over a distance the main goal to get suggested sessions for each week.' }
  }
  const goal = main!
  const raceMeters = goal.distance_meters!
  const phases = campaignPhases(campaign, goal)
  const phase = phaseOn(phases, today)
  if (!phase) return null

  const campaignStart = startOfDay(parseDate(campaign.start_date)!)
  const week = period.week
  const start = addDays(campaignStart, (week - 1) * 7)
  const end = addDays(start, 7)
  const raceDay = goal.date ? parseDate(goal.date) : null
  const raceWeek = raceDay ? raceDay >= start && raceDay < end : week === period.totalWeeks
  const notes: string[] = []
  const scheme = options.scheme ?? null

  // Paces
  const raceSeconds = goal.target_seconds || options.predictedSeconds || null
  const paceSource = goal.target_seconds ? 'target' : options.predictedSeconds ? 'prediction' : null
  const paces = raceSeconds ? trainingPaces(raceSeconds / (raceMeters / 1000), raceMeters) : null
  const pace = (which: keyof Paces, words: string) => (paces ? paceRange(...paces[which]) : words)
  const metersFor = (minutes: number, which: keyof Paces) => (minutes * 60 * 1000) / (paces ? average([...paces[which]]) : FALLBACK_PACE)

  // Volume
  const history = runningHistory(activities, start)
  const baseline = average(history.map((w) => w.meters))
  let target: number
  if (phase.name === 'Taper') {
    const taperStart = addDays(campaignStart, (phase.firstWeek - 1) * 7)
    const before = average(runningHistory(activities, taperStart).map((w) => w.meters))
    const weeksToRace = period.totalWeeks - week
    const factor = TAPER_FACTORS[Math.min(weeksToRace, TAPER_FACTORS.length - 1)]
    target = before * factor
    notes.push(`Taper: about ${Math.round(factor * 100)}% of the ${km(before)} a week before the taper, to arrive fresh.`)
  } else if (phase.name === 'Peak') {
    target = baseline
    notes.push(`Peak: hold the ${km(baseline)} a week of the last ${HISTORY_WEEKS} weeks and make the sessions count.`)
  } else {
    const ramp = phaseRamp(phase.name, scheme)
    if (week % LIGHT_WEEK_EVERY === 0) {
      target = baseline * LIGHT_WEEK_FACTOR
      notes.push(`A lighter week: every ${ordinalWeek(LIGHT_WEEK_EVERY)} week drops to ${Math.round(LIGHT_WEEK_FACTOR * 100)}% to absorb the training.`)
    } else {
      target = rampedVolume(baseline, ramp, scheme?.peak_weekly_meters ?? null)
      if (scheme && baseline >= scheme.peak_weekly_meters) {
        notes.push(`${phase.name}: hold the ${km(baseline)} a week of the last ${HISTORY_WEEKS} weeks, at or above the peak of your scheme.`)
      } else if (scheme && target >= scheme.peak_weekly_meters) {
        notes.push(`${phase.name}: ${km(target)}, the peak of your scheme.`)
      } else {
        notes.push(`${phase.name}: ${Math.round(ramp * 100)}% more than the ${km(baseline)} a week of the last ${HISTORY_WEEKS} weeks.`)
      }
    }
  }
  // The taper comes down on purpose; any other week starts from a minimum
  if (target < MIN_WEEK_METERS && phase.name !== 'Taper') {
    if (baseline < MIN_WEEK_METERS) notes.push(`Little running in the last ${HISTORY_WEEKS} weeks: start with ${km(MIN_WEEK_METERS)} and build from there.`)
    target = MIN_WEEK_METERS
  }

  const runDays = history.map((w) => w.days).filter((d) => d > 0)
  const runs = scheme
    ? Math.min(MAX_RUNS, Math.max(MIN_RUNS, scheme.runs_per_week))
    : Math.min(MAX_RUNS, Math.max(MIN_RUNS, runDays.length ? Math.round(median(runDays)) : MIN_RUNS))

  // Form
  const series = fitnessSeries(activities, today)
  const tsb = series.length ? series[series.length - 1].tsb : null
  const overreaching = tsb !== null && formBand(tsb) === 'Overreaching' && !raceWeek

  // Sessions
  const sessions: Omit<SuggestedSession, 'done'>[] = []
  const add = (type: SessionType, meters: number, detail: string, title = SESSION_LABELS[type]) =>
    sessions.push({
      type,
      title,
      meters: half(meters),
      detail,
      minMeters: half(meters) * MATCH_SHARE[type],
      maxPace: HARD_SESSIONS.has(type) && paces ? paces.easy[0] : null,
    })
  const weekInPhase = week - phase.firstWeek
  const short = raceMeters <= SHORT_RACE

  if (raceWeek) {
    add('shakeout', 4000, `4 km easy (${pace('easy', 'conversational')}) with 4 × 20 s strides, a day or two before the race`)
    const easyRuns = Math.max(1, runs - 2)
    const easyMeters = half(Math.max(MIN_EASY, (target - 4000) / easyRuns))
    for (let i = 0; i < easyRuns; i++) add('easy', easyMeters, `${km(easyMeters)} at ${pace('easy', 'an easy, conversational effort')}`)
    const targetText = goal.target_seconds ? `, target ${formatTimeInput(goal.target_seconds)}` : ''
    add('race', raceMeters, `${km(raceMeters)} at ${pace('race', 'race effort')}${targetText}`, goal.name)
    notes.push('Race week: keep it short and easy; the work is done.')
  } else {
    const hard: [SessionType, number, string][] = []
    const tempo = (minutes: number): [SessionType, number, string] => [
      'tempo',
      2 * WARM_UP + metersFor(minutes, 'threshold'),
      `2 km easy, ${minutes} min at ${pace('threshold', 'a comfortably hard effort')}, 2 km easy`,
    ]
    // The race-specific session: intervals for short races, race pace for longer ones
    const specific = (reps: number, raceKm: number): [SessionType, number, string] =>
      short
        ? [
            'intervals',
            2 * WARM_UP + reps * 1000 + (reps - 1) * 400,
            `2 km easy, ${reps} × 1 km at ${pace('interval', 'a hard but even effort')} with 400 m jogging, 2 km easy`,
          ]
        : ['race_pace', 2 * WARM_UP + raceKm * 1000, `2 km easy, ${raceKm} km at ${pace('race', 'race effort')}, 2 km easy`]
    const raceKm = (extra: number) => Math.min(14, Math.max(5, Math.round((raceMeters * 0.3) / 1000) + extra))
    if (phase.name === 'Build') {
      hard.push(tempo(Math.min(35, 20 + 5 * weekInPhase)))
      if ((scheme?.hard_build ?? 1) >= 2 && runs >= 4) hard.push(specific(4, raceKm(-2)))
    } else if (phase.name === 'Peak') {
      hard.push(specific(Math.min(6, 4 + weekInPhase), raceKm(weekInPhase)))
      if ((scheme?.hard_peak ?? 2) >= 2 && runs >= 4) hard.push(tempo(30))
    } else if (phase.name === 'Taper') {
      const [reps, rep] = short ? [4, 1000] : [3, 2000]
      hard.push([
        'race_pace',
        2 * WARM_UP + reps * rep + (reps - 1) * 400,
        `2 km easy, ${reps} × ${km(rep)} at ${pace('race', 'race effort')} with 400 m jogging, 2 km easy`,
      ])
    }

    // Long run
    const longMeters = longRunMeters(target, phase.name, raceMeters)
    const finish = phase.name === 'Peak' && !short ? half(Math.min(longMeters * 0.3, raceMeters * 0.25)) : 0
    add(
      'long',
      longMeters,
      finish
        ? `${km(longMeters)} at ${pace('easy', 'an easy effort')}, the last ${km(finish)} at ${pace('race', 'race effort')}`
        : `${km(longMeters)} at ${pace('easy', 'an easy, conversational effort')}`,
    )

    if (overreaching) {
      notes.push(`Your form is ${Math.round(tsb!)} (overreaching): the hard sessions are recovery runs this week. Get back to them when you feel fresh.`)
      for (let i = 0; i < hard.length; i++) add('recovery', 5000, `5 km at ${pace('recovery', 'a very easy effort')}`)
    } else {
      for (const [type, meters, detail] of hard) add(type, meters, detail)
    }

    const easyRuns = Math.max(0, runs - 1 - hard.length)
    const left = target - sessions.reduce((s, x) => s + x.meters, 0)
    const easyMeters = half(Math.max(MIN_EASY, left / Math.max(1, easyRuns)))
    for (let i = 0; i < easyRuns; i++) {
      const strides = phase.name === 'Base' && i === 0
      add(
        'easy',
        easyMeters,
        `${km(easyMeters)} at ${pace('easy', 'an easy, conversational effort')}${strides ? ', then 6 × 20 s strides' : ''}`,
        strides ? 'Easy run with strides' : SESSION_LABELS.easy,
      )
    }
    if (hard.length && !overreaching) notes.push('Keep an easy day between the hard sessions.')
  }

  // This week's runs
  const excluded = options.excludedIds ?? new Set<number>()
  const thisWeek = activities
    .filter((a) => {
      const d = parseDate(a.date)
      return isRunning(a) && d && d >= start && d < end && !excluded.has(a.id) && !(a.parent_id !== null && excluded.has(a.parent_id))
    })
    .sort((a, b) => a.date.localeCompare(b.date))
  const { done, extra } = matchRuns(sessions, thisWeek)

  return {
    kind: 'week',
    week,
    start,
    end,
    phase: phase.name,
    plannedMeters: sessions.filter((s) => s.type !== 'race').reduce((s, x) => s + x.meters, 0),
    doneMeters: thisWeek.reduce((s, a) => s + (a.distance_meters || 0), 0),
    baselineMeters: baseline,
    sessions: sessions.map((s, i) => ({ ...s, done: done[i] })),
    extra,
    paceSource,
    notes,
  }
}

const ordinalWeek = (n: number) => (n === 2 ? 'second' : n === 3 ? 'third' : n === 4 ? 'fourth' : `${n}th`)

/** The session types a race or an intensity stands for, best first. */
const KIND_SESSIONS: Record<string, SessionType[]> = {
  tempo: ['tempo', 'race_pace', 'intervals'],
  interval: ['intervals', 'race_pace', 'tempo'],
  race: ['race', 'race_pace', 'intervals', 'tempo'],
  recovery: ['recovery', 'shakeout', 'easy'],
}
const EASY_INTENSITIES = new Set(['easy', 'recovery'])
/** The sessions a run names: a race by its kind (unless run easy), any other run by its intensity. */
const sessionsOf = (run: Pick<TrainingActivity, 'kind' | 'intensity'>) =>
  KIND_SESSIONS[run.kind === 'race' && !EASY_INTENSITIES.has(run.intensity ?? '') ? 'race' : (run.intensity ?? '')]
const EASY_SESSIONS: SessionType[] = ['easy', 'shakeout', 'recovery']

type MatchRun = Pick<
  TrainingActivity,
  'id' | 'name' | 'date' | 'kind' | 'intensity' | 'distance_meters' | 'avg_speed_ms' | 'moving_seconds' | 'grade_adjusted_speed'
>

/** A run's average pace in s/km, grade-adjusted when known (trail runs), or null without one. */
export function runPace(run: Pick<MatchRun, 'distance_meters' | 'avg_speed_ms' | 'moving_seconds' | 'grade_adjusted_speed'>): number | null {
  const speed =
    run.grade_adjusted_speed && run.grade_adjusted_speed > 0
      ? run.grade_adjusted_speed
      : run.avg_speed_ms && run.avg_speed_ms > 0
        ? run.avg_speed_ms
        : run.distance_meters && run.moving_seconds > 0
          ? run.distance_meters / run.moving_seconds
          : null
  return speed ? 1000 / speed : null
}

/**
 * Whether a run does a session: it covers the session's least distance, and for a hard
 * session averages faster than easy pace (when both paces are known).
 */
export function runFits(session: Pick<SuggestedSession, 'minMeters' | 'maxPace'>, run: Parameters<typeof runPace>[0]): boolean {
  if ((run.distance_meters || 0) < session.minMeters) return false
  const pace = session.maxPace === null ? null : runPace(run)
  return pace === null || pace <= session.maxPace!
}

/**
 * Which run did which session: first runs whose kind or intensity names a session (a race, a
 * tempo run), then the rest as a long run or an easy session. A run only does a session it
 * fits (runFits): far enough, and fast enough for a hard one. Runs left over are extra.
 */
export function matchRuns(
  sessions: Pick<SuggestedSession, 'type' | 'meters' | 'minMeters' | 'maxPace'>[],
  runs: MatchRun[],
): { done: (SessionDone | null)[]; extra: SessionDone[] } {
  const done: (SessionDone | null)[] = sessions.map(() => null)
  const take = (types: SessionType[], run: MatchRun): boolean => {
    for (const type of types) {
      const i = sessions.findIndex((s, j) => s.type === type && !done[j] && runFits(s, run))
      if (i >= 0) {
        done[i] = { id: run.id, name: run.name, date: run.date, meters: run.distance_meters || 0 }
        return true
      }
    }
    return false
  }
  // Named runs first, so a run without a name cannot take the session a named one was for. A
  // run named as a hard one that does not fit its session does not count as an easy one either.
  const named = runs.filter((run) => sessionsOf(run))
  const unmatched = new Set(named.filter((run) => !take(sessionsOf(run), run)).map((run) => run.id))
  for (const run of runs) if (!sessionsOf(run) && !take(['long', ...EASY_SESSIONS], run)) unmatched.add(run.id)
  const extra = runs
    .filter((run) => unmatched.has(run.id))
    .map((run) => ({ id: run.id, name: run.name, date: run.date, meters: run.distance_meters || 0 }))
  return { done, extra }
}

/** Where a week's paces come from, to show under the sessions. */
export function paceSourceText(source: SuggestedWeek['paceSource'], main: Pick<Goal, 'name' | 'target_seconds'> | null): string {
  if (source === 'target' && main?.target_seconds) return `Paces from your target of ${formatDuration(main.target_seconds)} for ${main.name}.`
  if (source === 'prediction') return 'Paces from your predicted finish time; add a target time to the goal to train for that instead.'
  return 'Add a target time to the goal to get paces.'
}

// ── Picking the week ─────────────────────────────────────────────────────────

/**
 * This week's suggestions for a campaign, led by its main goal. Without a target time the
 * paces come from the predicted finish time, when `efforts` are given, by the prediction
 * method the runner picked (`choice`, see methodFor). Activities taken out of the campaign
 * (`excludedIds`) do not tick sessions off.
 */
export function campaignSuggestedWeek(
  campaign: Pick<Campaign, 'start_date' | 'end_date' | 'goals'> & { scheme?: CampaignScheme | null },
  activities: TrainingActivity[],
  efforts: BestEffortRow[] | null,
  excludedIds: Set<number> = new Set(),
  today = new Date(),
  choice: PredictionMethod | null = null,
  tanda = false,
): SuggestedWeek | NoSuggestions | null {
  const main = mainGoal(campaign.goals)
  const method = main && !main.target_seconds && efforts ? methodFor(main, activities, efforts, choice, today) : 'personal'
  const predictedSeconds =
    main && !main.target_seconds && efforts ? (predictToday(main, efforts, today, activities, undefined, method, tanda)?.seconds ?? null) : null
  return suggestedWeek(campaign, main, activities, { predictedSeconds, excludedIds, today, scheme: campaign.scheme ?? null })
}

/**
 * The campaign whose week the dashboard shows: one running today whose main goal can lead
 * suggestions, the next goal's own campaign first. Null without one.
 */
export function dashboardCampaign<C extends Pick<Campaign, 'id' | 'start_date' | 'end_date' | 'goals'>>(
  campaigns: C[],
  next: Pick<Goal, 'campaign_id'> | null,
  today = new Date(),
): C | null {
  const running = campaigns.filter((c) => campaignPeriod(c, today).state === 'active' && canSuggest(mainGoal(c.goals)))
  return running.find((c) => c.id === next?.campaign_id) ?? running[0] ?? null
}
