// The swimming profile: how campaigns towards a swim race or PR build up, and the swims a week
// holds, in metres. Paces are per 100 m and hang off the threshold pace (critical swim speed,
// CSS): the pace a swimmer can hold for about 30 minutes. Base is easy and technique swimming,
// build adds a threshold set, peak race-specific work (speed sets for races up to 1500 m,
// race-pace sets for longer ones), the taper keeps a short race-pace set, and race week is a
// shakeout and the race. Towards an open-water race (longer than 1500 m, as pool races stop
// there) the long swim goes to open water from the build on.
//
// Swimming carries far less impact than running, so volume may rise a little faster; the
// limits guard the shoulders and the habit, not the legs. There is no fitness projection or
// finish prediction for swimming: schemes follow the distance.

import { formatTimeInput } from '../../format/time'
import { parseDate } from '../../format/format'
import type { PhaseName } from '../campaignTools'
import type { BestEffortRow } from '../../core/types'
import { MATCH_SHARE } from './sessions'
import type { PlannedSession, SessionType, SuggestedSession } from './sessions'
import type { FitActivity, SafetyLimits, SchemeKey, SchemePreset, SportProfile, WeekContext } from './types'

/** Weekly distance suggested without any swimming in the weeks before: the shortest long and easy swims. */
export const MIN_SWIM_WEEK_METERS = 1800
/** Swims per week, whatever the history says. */
export const MIN_SWIMS = 2
export const MAX_SWIMS = 6
/** An easy swim takes at most this much: more distance needs more swims. */
const MAX_SWIM_METERS = 5000
/** The shortest easy and long swims: many swimmers do about 1000 m a time. */
const MIN_EASY = 800
const MIN_LONG = 1000
/** Weeks from this distance get the full warm-up and cool-down around a set; lighter weeks half. */
const FULL_WARM_UP_WEEK = 4000
/** Share of the week's distance in the main part of a set: threshold, race pace, speed. */
const SET_SHARE = { threshold: 0.15, race: 0.25, speed: 0.1 } as const
/** Races up to this distance get speed sets; longer ones race-pace sets. */
const SHORT_SWIM = 1500
/** Share of the week's distance that goes to the long swim. */
const LONG_SHARE: Record<PhaseName, number> = { Base: 0.25, Build: 0.28, Peak: 0.3, Taper: 0.25 }

export const SWIM_PRESETS: Record<SchemeKey, SchemePreset> = {
  just_enough: { ramp: 0.07, extraSessions: 0, hard_build: 1, hard_peak: 1 },
  balanced: { ramp: 0.08, extraSessions: 1, hard_build: 1, hard_peak: 2 },
  with_margin: { ramp: 0.12, extraSessions: 2, hard_build: 2, hard_peak: 2 },
}

export const SWIM_LIMITS: SafetyLimits = {
  maxLoadRatio: 1.6,
  cautionLoadRatio: 1.35,
  maxRamp: 0.12,
  steepRamp: 0.1,
  newGround: 1.25,
  balancedHistoryCap: 1.4,
  marginHistoryCap: 1.6,
}

/** Weekly peak of the Balanced build-up for a swim: 8 to 35 km, more for longer races (1500 m: 11 km, 3.8 km: 15.5 km, 10 km: 28 km). */
export function balancedSwimPeak(raceMeters: number): number {
  return Math.round(Math.min(35000, Math.max(8000, 8000 + 2 * raceMeters)) / 500) * 500
}

/** The usual and the shortest sensible build-up for a swim race, in weeks. */
export function usualSwimWeeks(raceMeters: number): { usual: number; least: number } {
  if (raceMeters <= 2000) return { usual: 8, least: 6 }
  if (raceMeters <= 5000) return { usual: 12, least: 8 }
  return { usual: 16, least: 12 }
}

/** "800 m" below 10 km, "12.5 km" from there. */
export function swimDistanceText(meters: number): string {
  const rounded = Math.round(meters / 100) * 100
  return rounded < 10000 ? `${rounded} m` : `${Number((rounded / 1000).toFixed(1))} km`
}

/** Rounded to 100 m. */
const hundred = (meters: number) => Math.round(meters / 100) * 100
const m = swimDistanceText

/** The long swim of a week: a share of its distance, at least 1000 m, at most the race (3 to 8 km). */
export function longSwimMeters(weekMeters: number, phase: PhaseName, raceMeters: number): number {
  const cap = Math.min(8000, Math.max(3000, raceMeters))
  return hundred(Math.min(cap, Math.max(MIN_LONG, weekMeters * LONG_SHARE[phase])))
}

// ── Paces ────────────────────────────────────────────────────────────────────

/** Seconds per 100 m. */
type Pace = number

/** "1:45–1:50 /100m" */
export function swimPaceRange(low: Pace, high: Pace): string {
  const text = (p: Pace) => formatTimeInput(Math.round(p))
  const a = text(Math.min(low, high))
  const b = text(Math.max(low, high))
  return a === b ? `${a} /100m` : `${a}–${b} /100m`
}

/**
 * How much slower than threshold pace a race over this distance goes, in s/100 m: a 400 m is
 * raced faster than threshold, 1500 m about at it, longer swims slower.
 */
export function raceOffset(raceMeters: number): number {
  if (raceMeters <= 400) return -3
  if (raceMeters <= 1500) return 1
  if (raceMeters <= 4000) return 3
  return 6
}

/** Training paces in s/100 m from the threshold pace, the race pace given or else worked out from it. */
export function swimPaces(css: Pace, raceMeters: number, racePace: Pace = css + raceOffset(raceMeters)) {
  return {
    race: [racePace * 0.99, racePace * 1.01] as const,
    threshold: [css - 1, css + 2] as const,
    interval: [css - 4, css - 2] as const,
    easy: [css + 8, css + 12] as const,
    recovery: [css + 15, css + 20] as const,
  }
}

type Paces = ReturnType<typeof swimPaces>

/** The threshold pace is at most this much slower than the 400 m pace, in s/100 m. */
export const MAX_CSS_BEHIND_400 = 8

/** Weeks of best efforts that say what the threshold pace is now. */
export const CSS_WEEKS = 12

/**
 * The threshold pace (critical swim speed) in s/100 m from the best 200 m and 400 m of the last
 * CSS_WEEKS: the speed between them, (400 − 200) / (t400 − t200). Pool swims only (and swims not
 * known to be in open water), as open-water distances are rough. Null without both, or when
 * they make no sense (the 400 m not slower per 100 m than the 200 m).
 *
 * At most 8 s/100 m slower than the 400 m pace (it is never faster: that is the 400 m slower
 * than the 200 m above): best efforts in the pool include the rest at the wall and often come
 * from different swims, so the formula alone can land far slower than the pace held over 400 m.
 */
export function thresholdPace(efforts: BestEffortRow[], today: Date): Pace | null {
  const from = new Date(today.getTime() - CSS_WEEKS * 7 * 86400000)
  const best = (distance: number) => {
    let fastest: number | null = null
    for (const e of efforts) {
      if (e.sport !== 'swimming' || Math.abs(e.distance_meters - distance) > 0.5 || e.swim_location === 'open_water') continue
      const d = parseDate(e.date)
      if (!d || d < from || d > today) continue
      if (fastest === null || e.duration_seconds < fastest) fastest = e.duration_seconds
    }
    return fastest
  }
  const t200 = best(200)
  const t400 = best(400)
  if (t200 === null || t400 === null || t400 <= 2 * t200) return null
  return Math.min(t400 / 4 + MAX_CSS_BEHIND_400, (t400 - t200) / 2)
}

// ── The week ─────────────────────────────────────────────────────────────────

const SWIM_LABELS: Record<SessionType, string> = {
  easy: 'Easy swim',
  long: 'Long swim',
  tempo: 'Threshold set',
  intervals: 'Speed set',
  race_pace: 'Race-pace set',
  recovery: 'Recovery swim',
  shakeout: 'Shakeout',
  race: 'Race',
  brick: 'Brick',
}

/** The swims of a week, from its volume and phase; paces from the target, else the threshold pace from best efforts. */
function buildSwimWeek(ctx: WeekContext): { sessions: PlannedSession[]; notes: string[]; paceSource?: 'threshold' } {
  const { goal, raceMeters, phase, weekInPhase, raceWeek, target, sessions: swims, scheme, overreaching, tsb, raceSeconds } = ctx
  const notes: string[] = []
  const racePace = raceSeconds ? raceSeconds / (raceMeters / 100) : null
  const measured = racePace === null ? thresholdPace(ctx.efforts, ctx.today) : null
  const css = racePace !== null ? racePace - raceOffset(raceMeters) : measured
  const paces: Paces | null = css === null ? null : swimPaces(css, raceMeters, racePace ?? undefined)
  const pace = (which: keyof Paces, words: string) => (paces ? swimPaceRange(...paces[which]) : words)
  // Pool races stop at 1500 m: anything longer is swum in open water
  const openWater = raceMeters > SHORT_SWIM

  const sessions: PlannedSession[] = []
  const add = (type: SessionType, meters: number, detail: string, title = SWIM_LABELS[type]) =>
    sessions.push({
      type,
      title,
      volume: hundred(meters),
      detail,
      minVolume: hundred(meters) * MATCH_SHARE[type],
      // Sets come with rest, so a swim's average pace says little: distance ticks them off
      maxPace: null,
    })
  const short = raceMeters <= SHORT_SWIM
  // Warm-up and cool-down around a set: half in light weeks, where a swim is about 1000 m
  const [warmUp, coolDown] = target >= FULL_WARM_UP_WEEK ? [400, 200] : [200, 100]
  const around = `${warmUp} m easy, then`
  const after = `${coolDown} m easy`
  /** Repeats for a set: its share of the week in reps of `rep` metres, within the bounds. */
  const repsFor = (share: number, rep: number, least: number, most: number) =>
    Math.max(least, Math.min(most, Math.round((target * share) / rep)))

  if (raceWeek) {
    const shakeout = target >= FULL_WARM_UP_WEEK ? 1000 : 600
    add('shakeout', shakeout, `${shakeout} m easy (${pace('easy', 'relaxed')}) with 4 × 25 m fast, a day or two before the race`)
    const easySwims = Math.max(1, swims - 2)
    const easyMeters = hundred(Math.max(MIN_EASY, (target - shakeout) / easySwims))
    for (let i = 0; i < easySwims; i++) add('easy', easyMeters, `${m(easyMeters)} at ${pace('easy', 'an easy, relaxed effort')}`)
    const targetText = goal.target_seconds ? `, target ${formatTimeInput(goal.target_seconds)}` : ''
    add('race', raceMeters, `${m(raceMeters)} at ${pace('race', 'race effort')}${targetText}`, goal.name)
    notes.push('Race week: keep it short and easy; the work is done.')
    return { sessions, notes, paceSource: measured !== null ? 'threshold' : undefined }
  }

  const hard: [SessionType, number, string][] = []
  const threshold = (most: number): [SessionType, number, string] => {
    const reps = repsFor(SET_SHARE.threshold, 100, 6, most)
    return [
      'tempo',
      warmUp + reps * 100 + coolDown,
      `${around} ${reps} × 100 m at ${pace('threshold', 'a hard but even effort')} with 15 s rest, ${after}`,
    ]
  }
  // The race-specific set: speed for short races, race pace for longer ones
  const repMeters = Math.min(1000, Math.max(200, hundred(raceMeters / 5)))
  // Each set takes its share of the week, growing through the phase up to `most` repeats
  const specific = (most: number): [SessionType, number, string] => {
    if (short) {
      const reps = repsFor(SET_SHARE.speed, 50, 6, most)
      return ['intervals', warmUp + reps * 50 + coolDown, `${around} ${reps} × 50 m at ${pace('interval', 'a fast effort')} with 20 s rest, ${after}`]
    }
    const reps = repsFor(SET_SHARE.race, repMeters, 2, most)
    return ['race_pace', warmUp + reps * repMeters + coolDown, `${around} ${reps} × ${m(repMeters)} at ${pace('race', 'race effort')} with 30 s rest, ${after}`]
  }
  if (phase === 'Build') {
    hard.push(threshold(Math.min(20, 8 + 2 * weekInPhase)))
    if ((scheme?.hard_build ?? 1) >= 2 && swims >= 4) hard.push(specific(short ? 10 : 3))
  } else if (phase === 'Peak') {
    hard.push(specific(short ? Math.min(16, 10 + 2 * weekInPhase) : Math.min(5, 3 + weekInPhase)))
    if ((scheme?.hard_peak ?? 2) >= 2 && swims >= 4) hard.push(threshold(16))
  } else if (phase === 'Taper') {
    const rep = short ? 100 : 200
    const reps = repsFor(SET_SHARE.threshold, rep, short ? 4 : 2, short ? 6 : 4)
    hard.push(['race_pace', warmUp + reps * rep + coolDown, `${around} ${reps} × ${rep} m at ${pace('race', 'race effort')} with 30 s rest, ${after}`])
  }

  // Long swim, in open water towards an open-water race once the build starts: its share of
  // the week, and at least as long as the other swims would be when the week is shared evenly
  // and as the longest set
  const hardMeters = overreaching ? hard.length * MIN_EASY : hard.reduce((sum, [, meters]) => sum + hundred(meters), 0)
  const even = (target - hardMeters) / Math.max(1, swims - hard.length)
  const longestSet = overreaching ? 0 : Math.max(0, ...hard.map(([, meters]) => hundred(meters)))
  const longCap = Math.min(8000, Math.max(3000, raceMeters))
  const longMeters = hundred(Math.min(longCap, Math.max(longSwimMeters(target, phase, raceMeters), even, longestSet)))
  const outside = openWater && phase !== 'Base'
  add(
    'long',
    longMeters,
    `${m(longMeters)} at ${pace('easy', 'an easy, steady effort')}${outside ? ', in open water if you can, sighting every 6 to 8 strokes' : ''}`,
  )

  if (overreaching) {
    notes.push(`Your form is ${Math.round(tsb!)} (overreaching): the hard sets are recovery swims this week. Get back to them when you feel fresh.`)
    for (let i = 0; i < hard.length; i++) add('recovery', MIN_EASY, `${m(MIN_EASY)} at ${pace('recovery', 'a very easy effort')}`)
  } else {
    for (const [type, meters, detail] of hard) add(type, meters, detail)
  }

  const easySwims = Math.max(0, swims - 1 - hard.length)
  const left = target - sessions.reduce((s, x) => s + x.volume, 0)
  // No easy swim longer than the long one, unless the long swim is at its cap (the race)
  const easyCap = longMeters < longCap ? longMeters : MAX_SWIM_METERS
  const easyMeters = hundred(Math.min(easyCap, Math.max(MIN_EASY, left / Math.max(1, easySwims))))
  for (let i = 0; i < easySwims; i++) {
    const drills = phase === 'Base' && i === 0
    add(
      'easy',
      easyMeters,
      `${m(easyMeters)} at ${pace('easy', 'an easy, relaxed effort')}${drills ? ', with 8 × 50 m technique drills' : ''}`,
      drills ? 'Technique swim' : SWIM_LABELS.easy,
    )
  }
  if (hard.length && !overreaching) notes.push('Keep an easy swim or a day off between the hard sets.')
  if (outside && phase === 'Build' && weekInPhase === 0) notes.push('Practise in open water from now on: sighting, swimming in a wetsuit if the race allows one.')
  return { sessions, notes, paceSource: measured !== null ? 'threshold' : undefined }
}

/** A swim does a session when it covers the session's least distance. */
export function swimFits(session: Pick<SuggestedSession, 'minVolume' | 'maxPace'>, swim: FitActivity): boolean {
  return (swim.distance_meters || 0) >= session.minVolume
}

/** How swims tick off sessions, to show under them. */
export const SWIM_MATCHING_TEXT =
  'A swim ticks off a session when it covers at least 70% of an easy swim, 80% of a long swim or a set, warm-up and ' +
  'cool-down included; pace does not count, as sets come with rest. Set a swim\'s intensity to tempo or interval to tick ' +
  'off the matching set.'

export const SWIMMING_PROFILE: SportProfile = {
  key: 'swimming',
  sports: new Set(['swimming']),
  volumeWord: 'swimming',
  volumeUnit: 'meters',
  volumeOf: (a) => a.distance_meters || 0,
  raceVolume: (raceMeters) => raceMeters,
  volumeNoun: 'distance',
  pastParticiple: 'swum',
  volumeText: swimDistanceText,
  sessionsText: (count) => `${count} swims`,
  sessionWord: 'swim',
  longWord: 'long swim',
  pastTense: 'swam',
  matchingText: SWIM_MATCHING_TEXT,
  predicts: false,
  usesEfforts: true,
  minWeekVolume: MIN_SWIM_WEEK_METERS,
  minSessions: MIN_SWIMS,
  maxSessions: MAX_SWIMS,
  maxSessionVolume: MAX_SWIM_METERS,
  baseRamp: 0.08,
  buildRamp: 0.06,
  lightWeekEvery: 4,
  lightWeekFactor: 0.8,
  taperFactors: [0.5, 0.7, 0.85],
  limits: SWIM_LIMITS,
  presets: SWIM_PRESETS,
  searchRamps: [0.06, 0.08, 0.12],
  searchStep: 1000,
  peakStep: 500,
  maxPeakVolume: 40000,
  balancedPeak: balancedSwimPeak,
  usualCampaignWeeks: usualSwimWeeks,
  longSessionVolume: longSwimMeters,
  buildWeek: buildSwimWeek,
  fits: swimFits,
}
