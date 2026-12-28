// The running profile: how campaigns towards a running race or PR build up, and the runs a week
// holds. Base is easy running with strides, build adds a tempo run, peak race-specific work
// (intervals for races up to 10 km, race-pace runs for longer ones), the taper keeps a short
// race-pace session, and race week is a shakeout and the race.

import { formatTimeInput } from '../../format/time'
import { RIEGEL_EXPONENT } from '../../training/performance'
import type { PhaseName } from '../campaignTools'
import { HARD_SESSIONS, MATCH_SHARE, SESSION_LABELS } from './sessions'
import type { PlannedSession, SessionType, SuggestedSession } from './sessions'
import type { FitActivity, SafetyLimits, SchemeKey, SchemePreset, SportProfile, WeekContext } from './types'

/** Weekly distance rise in base and build weeks: below the ramp rate that counts as steep. */
export const BASE_RAMP = 0.07
export const BUILD_RAMP = 0.05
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
/** An easy day takes at most this much: more distance needs more runs. */
const MAX_RUN_METERS = 14000
/** Share of the week's distance that goes to the long run: more as race day comes closer. */
export const LONG_SHARE: Record<PhaseName, number> = { Base: 0.3, Build: 0.32, Peak: 0.35, Taper: 0.3 }
/** Warm-up plus cool-down around a hard session. */
const WARM_UP = 2000
const MIN_EASY = 4000
/** Pace assumed for distances when the goal has no pace: 5:30 /km. */
const FALLBACK_PACE = 330
/** Races up to this distance get interval work; longer ones race-pace runs. */
const SHORT_RACE = 10500

export const SCHEME_PRESETS: Record<SchemeKey, SchemePreset> = {
  just_enough: { ramp: 0.06, extraSessions: 0, hard_build: 1, hard_peak: 1 },
  balanced: { ramp: 0.07, extraSessions: 1, hard_build: 1, hard_peak: 2 },
  with_margin: { ramp: 0.1, extraSessions: 2, hard_build: 2, hard_peak: 2 },
}

/** The weekly rises the search tries; the last is the most any scheme plans (MAX_RAMP). */
export const SEARCH_RAMPS = [0.05, 0.07, 0.1]
export const MAX_LOAD_RATIO = 1.5
export const CAUTION_LOAD_RATIO = 1.3
export const MAX_RAMP = 0.1
export const BALANCED_HISTORY_CAP = 1.3
export const MARGIN_HISTORY_CAP = 1.5

export const RUNNING_LIMITS: SafetyLimits = {
  maxLoadRatio: MAX_LOAD_RATIO,
  cautionLoadRatio: CAUTION_LOAD_RATIO,
  maxRamp: MAX_RAMP,
  steepRamp: 0.08,
  newGround: 1.2,
  balancedHistoryCap: BALANCED_HISTORY_CAP,
  marginHistoryCap: MARGIN_HISTORY_CAP,
}

/** Weekly peak of the Balanced build-up for a race: 25 to 80 km, more for longer races. */
export function balancedPeak(raceMeters: number): number {
  return Math.round(Math.min(80000, Math.max(25000, 20000 + 1.4 * raceMeters)) / 500) * 500
}

/** The usual and the shortest sensible build-up for a race distance, in weeks. */
export function usualCampaignWeeks(raceMeters: number): { usual: number; least: number } {
  if (raceMeters <= 5500) return { usual: 8, least: 6 }
  if (raceMeters <= 11000) return { usual: 10, least: 8 }
  if (raceMeters <= 22000) return { usual: 12, least: 10 }
  if (raceMeters <= 43000) return { usual: 16, least: 12 }
  return { usual: 20, least: 16 }
}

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

const average = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0)

// ── The week ─────────────────────────────────────────────────────────────────

/** The runs of a week, from its volume and phase; paces from the race time when there is one. */
function buildRunningWeek(ctx: WeekContext): { sessions: PlannedSession[]; notes: string[] } {
  const { goal, raceMeters, phase, weekInPhase, raceWeek, target, sessions: runs, scheme, overreaching, tsb, raceSeconds } = ctx
  const notes: string[] = []
  const paces = raceSeconds ? trainingPaces(raceSeconds / (raceMeters / 1000), raceMeters) : null
  const pace = (which: keyof Paces, words: string) => (paces ? paceRange(...paces[which]) : words)
  const metersFor = (minutes: number, which: keyof Paces) => (minutes * 60 * 1000) / (paces ? average([...paces[which]]) : FALLBACK_PACE)

  const sessions: PlannedSession[] = []
  const add = (type: SessionType, meters: number, detail: string, title = SESSION_LABELS[type]) =>
    sessions.push({
      type,
      title,
      volume: half(meters),
      detail,
      minVolume: half(meters) * MATCH_SHARE[type],
      maxPace: HARD_SESSIONS.has(type) && paces ? paces.easy[0] : null,
    })
  const short = raceMeters <= SHORT_RACE

  if (raceWeek) {
    add('shakeout', 4000, `4 km easy (${pace('easy', 'conversational')}) with 4 × 20 s strides, a day or two before the race`)
    const easyRuns = Math.max(1, runs - 2)
    const easyMeters = half(Math.max(MIN_EASY, (target - 4000) / easyRuns))
    for (let i = 0; i < easyRuns; i++) add('easy', easyMeters, `${km(easyMeters)} at ${pace('easy', 'an easy, conversational effort')}`)
    const targetText = goal.target_seconds ? `, target ${formatTimeInput(goal.target_seconds)}` : ''
    add('race', raceMeters, `${km(raceMeters)} at ${pace('race', 'race effort')}${targetText}`, goal.name)
    notes.push('Race week: keep it short and easy; the work is done.')
    return { sessions, notes }
  }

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
  if (phase === 'Build') {
    hard.push(tempo(Math.min(35, 20 + 5 * weekInPhase)))
    if ((scheme?.hard_build ?? 1) >= 2 && runs >= 4) hard.push(specific(4, raceKm(-2)))
  } else if (phase === 'Peak') {
    hard.push(specific(Math.min(6, 4 + weekInPhase), raceKm(weekInPhase)))
    if ((scheme?.hard_peak ?? 2) >= 2 && runs >= 4) hard.push(tempo(30))
  } else if (phase === 'Taper') {
    const [reps, rep] = short ? [4, 1000] : [3, 2000]
    hard.push([
      'race_pace',
      2 * WARM_UP + reps * rep + (reps - 1) * 400,
      `2 km easy, ${reps} × ${km(rep)} at ${pace('race', 'race effort')} with 400 m jogging, 2 km easy`,
    ])
  }

  // Long run
  const longMeters = longRunMeters(target, phase, raceMeters)
  const finish = phase === 'Peak' && !short ? half(Math.min(longMeters * 0.3, raceMeters * 0.25)) : 0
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
  const left = target - sessions.reduce((s, x) => s + x.volume, 0)
  const easyMeters = half(Math.max(MIN_EASY, left / Math.max(1, easyRuns)))
  for (let i = 0; i < easyRuns; i++) {
    const strides = phase === 'Base' && i === 0
    add(
      'easy',
      easyMeters,
      `${km(easyMeters)} at ${pace('easy', 'an easy, conversational effort')}${strides ? ', then 6 × 20 s strides' : ''}`,
      strides ? 'Easy run with strides' : SESSION_LABELS.easy,
    )
  }
  if (hard.length && !overreaching) notes.push('Keep an easy day between the hard sessions.')
  return { sessions, notes }
}

// ── Ticking sessions off ─────────────────────────────────────────────────────

/** A run's average pace in s/km, grade-adjusted when known (trail runs), or null without one. */
export function runPace(run: FitActivity): number | null {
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
export function runFits(session: Pick<SuggestedSession, 'minVolume' | 'maxPace'>, run: FitActivity): boolean {
  if ((run.distance_meters || 0) < session.minVolume) return false
  const pace = session.maxPace === null ? null : runPace(run)
  return pace === null || pace <= session.maxPace!
}

/** How runs tick off sessions, to show under them. */
export const RUN_MATCHING_TEXT =
  'A run ticks off a session when it covers at least 70% of an easy run, 80% of a long run or hard session, and for a hard ' +
  'session averages faster than easy pace (grade-adjusted on hills). Set a run\'s intensity to tempo or interval to tick off ' +
  'the matching hard session.'

export const RUNNING_PROFILE: SportProfile = {
  key: 'running',
  sports: new Set(['running', 'trail_running']),
  volumeWord: 'running',
  volumeUnit: 'meters',
  volumeOf: (a) => a.distance_meters || 0,
  raceVolume: (raceMeters) => raceMeters,
  volumeNoun: 'distance',
  pastParticiple: 'run',
  volumeText: kmText,
  sessionsText: (count) => `${count} runs`,
  sessionWord: 'run',
  longWord: 'long run',
  pastTense: 'ran',
  matchingText: RUN_MATCHING_TEXT,
  predicts: true,
  usesEfforts: true,
  minWeekVolume: MIN_WEEK_METERS,
  minSessions: MIN_RUNS,
  maxSessions: MAX_RUNS,
  maxSessionVolume: MAX_RUN_METERS,
  baseRamp: BASE_RAMP,
  buildRamp: BUILD_RAMP,
  lightWeekEvery: LIGHT_WEEK_EVERY,
  lightWeekFactor: LIGHT_WEEK_FACTOR,
  taperFactors: TAPER_FACTORS,
  limits: RUNNING_LIMITS,
  presets: SCHEME_PRESETS,
  searchRamps: SEARCH_RAMPS,
  searchStep: 2500,
  peakStep: 500,
  maxPeakVolume: 110000,
  balancedPeak,
  usualCampaignWeeks,
  longSessionVolume: longRunMeters,
  buildWeek: buildRunningWeek,
  fits: runFits,
}
