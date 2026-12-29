// The cycling profile: how campaigns towards a ride (a time trial, a gran fondo) or a cycling PR
// build up, and the rides a week holds. Volume is moving time, in seconds: hills, wind and
// company make 100 km take anywhere from three to five hours, so kilometres say little about
// how much a week asked. For the same reason efforts are heart rates, not speeds, or watts for
// riders whose recent rides recorded power, and no finish time is predicted.
//
// Base is endurance riding with some cadence drills, build adds threshold blocks, peak
// race-specific work (short hard intervals for races up to 1½ hours, blocks at race effort in the
// long ride for longer ones), the taper keeps a few minutes at race effort, and race week is
// a leg opener and the race.

import { formatTimeInput } from '../../format/time'
import { estimatedFtp, withPowerCurve } from '../../training/performance'
import type { TrainingActivity } from '../../core/types'
import type { PhaseName } from '../campaignTools'
import { MATCH_SHARE } from './sessions'
import type { PlannedSession, SessionType, SuggestedSession } from './sessions'
import type { FitActivity, PaceSource, SafetyLimits, SchemeKey, SchemePreset, SportProfile, WeekContext } from './types'

const MINUTE = 60
const HOUR = 3600

/** Weekly riding suggested without any in the weeks before. */
export const MIN_RIDE_WEEK = 2.5 * HOUR
/** Rides per week, whatever the history says. */
export const MIN_RIDES = 2
export const MAX_RIDES = 6
/** An easy ride takes at most this long: more volume needs more rides. */
const MAX_EASY = 2.5 * HOUR
const MIN_EASY = 45 * MINUTE
const MIN_LONG = 90 * MINUTE
/** Weeks from this long get the full warm-up and cool-down around a set. */
const FULL_WARM_UP_WEEK = 4 * HOUR
/** Races up to this long get short hard intervals; longer ones blocks at race effort in the long ride. */
const SHORT_RACE = 1.5 * HOUR
/** Share of the week's time that goes to the long ride: about half, as many riders have one real ride a week. */
const LONG_SHARE: Record<PhaseName, number> = { Base: 0.45, Build: 0.5, Peak: 0.55, Taper: 0.45 }
/** Share of the week's time in the work of a set. */
const SET_SHARE = { threshold: 0.15, interval: 0.08 } as const

export const CYCLING_PRESETS: Record<SchemeKey, SchemePreset> = {
  just_enough: { ramp: 0.07, extraSessions: 0, hard_build: 1, hard_peak: 1 },
  balanced: { ramp: 0.08, extraSessions: 1, hard_build: 1, hard_peak: 2 },
  with_margin: { ramp: 0.12, extraSessions: 2, hard_build: 2, hard_peak: 2 },
}

/**
 * Riding has no impact, so it may rise a little faster than running, and go further past the most
 * ever ridden: many ride now and then, on the fitness of another sport.
 */
export const CYCLING_LIMITS: SafetyLimits = {
  maxLoadRatio: 1.6,
  cautionLoadRatio: 1.35,
  maxRamp: 0.12,
  steepRamp: 0.1,
  newGround: 1.25,
  balancedHistoryCap: 1.8,
  marginHistoryCap: 2.2,
}

/** Weekly peak of the Balanced build-up: 4 to 14 hours, more for longer races (40 km: 5:30 h, 100 km: 9 h). */
export function balancedRidePeak(raceSeconds: number): number {
  const quarter = 15 * MINUTE
  return Math.round(Math.min(14 * HOUR, Math.max(4 * HOUR, 3 * HOUR + 1.5 * raceSeconds)) / quarter) * quarter
}

/** The usual and the shortest sensible build-up for a race taking this long, in weeks. */
export function usualRideWeeks(raceSeconds: number): { usual: number; least: number } {
  if (raceSeconds <= 1.5 * HOUR) return { usual: 8, least: 6 }
  if (raceSeconds <= 3.5 * HOUR) return { usual: 10, least: 8 }
  if (raceSeconds <= 6 * HOUR) return { usual: 12, least: 10 }
  return { usual: 16, least: 12 }
}

/** "45 min" below an hour, "2:30 h" (to 5 minutes) from there. */
export function rideTimeText(seconds: number): string {
  const minutes = Math.round(seconds / MINUTE)
  if (minutes < 60) return `${minutes} min`
  const rounded = Math.round(minutes / 5) * 5
  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, '0')} h`
}

const t = rideTimeText
/** Rounded to 5 minutes. */
const five = (seconds: number) => Math.round(seconds / 300) * 300

/** The longest a long ride gets: 80% of the race, within 2 to 5 hours. */
const longCap = (raceSeconds: number) => Math.min(5 * HOUR, Math.max(2 * HOUR, 0.8 * raceSeconds))

/** The long ride of a week: a share of its time, at least 90 minutes. */
export function longRideSeconds(weekSeconds: number, phase: PhaseName, raceSeconds: number): number {
  return five(Math.min(longCap(raceSeconds), Math.max(MIN_LONG, weekSeconds * LONG_SHARE[phase])))
}

// ── Efforts ──────────────────────────────────────────────────────────────────

type Effort = 'recovery' | 'easy' | 'threshold' | 'interval' | 'race'
type Range = readonly [number, number]

/** Efforts as shares of the maximum heart rate, in line with the app's heart-rate zones. */
const HEART_RATE: Record<Exclude<Effort, 'race'>, Range> = {
  recovery: [0.5, 0.6],
  easy: [0.6, 0.75],
  threshold: [0.8, 0.9],
  interval: [0.9, 1],
}
/** Efforts as shares of FTP. */
const POWER: Record<Exclude<Effort, 'race'>, Range> = {
  recovery: [0.4, 0.55],
  easy: [0.56, 0.75],
  threshold: [0.9, 1],
  interval: [1.06, 1.2],
}

/** What a race taking this long is ridden at: the longer, the easier. */
export function raceEffort(raceSeconds: number): { heartRate: Range; power: Range } {
  if (raceSeconds <= SHORT_RACE) return { heartRate: [0.82, 0.92], power: [0.9, 1] }
  if (raceSeconds <= 3.5 * HOUR) return { heartRate: [0.75, 0.85], power: [0.75, 0.88] }
  return { heartRate: [0.7, 0.8], power: [0.65, 0.78] }
}

/** Efforts to ride at, from recent power or else the maximum heart rate; in words without either. */
export function rideEfforts(
  activities: TrainingActivity[],
  maxHr: number | null,
  raceSeconds: number,
  today: Date,
): { source: PaceSource; text: (which: Effort, words: string) => string } {
  const ftp = estimatedFtp(withPowerCurve(activities, 'cycling'), today)?.ftp ?? null
  const race = raceEffort(raceSeconds)
  const range = ([low, high]: Range, of: number, unit: string, step: number) =>
    `${Math.round((low * of) / step) * step}–${Math.round((high * of) / step) * step} ${unit}`
  if (ftp) return { source: 'power', text: (which) => range(which === 'race' ? race.power : POWER[which], ftp, 'W', 5) }
  if (maxHr) return { source: 'heart_rate', text: (which) => range(which === 'race' ? race.heartRate : HEART_RATE[which], maxHr, 'bpm', 1) }
  return { source: 'effort', text: (_, words) => words }
}

// ── The week ─────────────────────────────────────────────────────────────────

const RIDE_LABELS: Record<SessionType, string> = {
  easy: 'Endurance ride',
  long: 'Long ride',
  tempo: 'Threshold ride',
  intervals: 'Interval ride',
  race_pace: 'Race-effort ride',
  recovery: 'Recovery ride',
  shakeout: 'Leg opener',
  race: 'Race',
  brick: 'Brick',
}

/** The app's heart-rate zones from Z4 up count as hard. */
const HARD_ZONE = 3
/** A ride did a set when it held a hard heart rate for this share of the set's work: more than the hills of an easy ride add up to. */
const HARD_SHARE = 0.7
/** A ride this much longer than a set is no longer that set, however hard its hills were. */
const MOST_OF_SET = 1.5

interface HardSet {
  type: SessionType
  seconds: number
  detail: string
  /** Time at a hard heart rate that shows the set was done. */
  minHardSeconds?: number
}

/** The rides of a week, from its volume and phase. */
function buildRideWeek(ctx: WeekContext): { sessions: PlannedSession[]; notes: string[]; paceSource?: PaceSource } {
  const { goal, raceMeters, expectedSeconds: raceTime, phase, weekInPhase, raceWeek, target, sessions: rides, scheme, overreaching, tsb } = ctx
  const notes: string[] = []
  const { source, text: effort } = rideEfforts(ctx.activities, ctx.maxHr, raceTime, ctx.today)
  const easyText = effort('easy', 'an easy, conversational effort')
  const raceText = effort('race', 'race effort')
  const short = raceTime <= SHORT_RACE

  const sessions: PlannedSession[] = []
  const add = (type: SessionType, seconds: number, detail: string, title = RIDE_LABELS[type], minHardSeconds?: number) =>
    sessions.push({
      type,
      title,
      volume: five(seconds),
      detail,
      minVolume: five(seconds) * MATCH_SHARE[type],
      // Speed says little on a bike: time ticks rides off
      maxPace: null,
      ...(minHardSeconds ? { minHardSeconds } : {}),
    })

  if (raceWeek) {
    const opener = 45 * MINUTE
    add('shakeout', opener, `${t(opener)} at ${easyText} with 4 × 1 min fast, a day or two before the race`)
    const easyRides = Math.max(1, rides - 2)
    const easy = five(Math.min(MAX_EASY, Math.max(MIN_EASY, (target - opener) / easyRides)))
    for (let i = 0; i < easyRides; i++) add('easy', easy, `${t(easy)} at ${easyText}`)
    const km = Number((raceMeters / 1000).toFixed(1))
    const targetText = goal.target_seconds
      ? `, target ${formatTimeInput(goal.target_seconds)} (${((raceMeters / goal.target_seconds) * 3.6).toFixed(1)} km/h)`
      : ''
    // Its real length: a short PR would round to nothing
    sessions.push({ type: 'race', title: goal.name, volume: raceTime, detail: `${km} km at ${raceText}${targetText}`, minVolume: 0, maxPace: null })
    notes.push('Race week: keep it short and easy; the work is done.')
    return { sessions, notes, paceSource: source }
  }

  const [warmUp, coolDown] = target >= FULL_WARM_UP_WEEK ? [15, 10] : [10, 5]
  /** A set of `reps` blocks with easy riding between, warm-up and cool-down around it. */
  const set = (type: SessionType, reps: number, minutes: number, rest: number, at: string, hard = true): HardSet => ({
    type,
    seconds: (warmUp + reps * minutes + (reps - 1) * rest + coolDown) * MINUTE,
    detail: `${warmUp} min easy, ${reps} × ${minutes} min at ${at} with ${rest} min easy between, ${coolDown} min easy`,
    minHardSeconds: hard ? reps * minutes * MINUTE * HARD_SHARE : undefined,
  })
  const repsFor = (share: number, minutes: number, least: number, most: number) =>
    Math.max(least, Math.min(most, Math.round((target * share) / (minutes * MINUTE))))
  const threshold = (most: number) =>
    set('tempo', repsFor(SET_SHARE.threshold, 10, 2, most), 10, 5, effort('threshold', 'a comfortably hard effort'))
  const intervals = (most: number) =>
    set('intervals', repsFor(SET_SHARE.interval, 4, 3, most), 4, 3, effort('interval', 'a hard but even effort'))

  const hard: HardSet[] = []
  if (phase === 'Build') {
    hard.push(threshold(Math.min(4, 2 + weekInPhase)))
    if ((scheme?.hard_build ?? 1) >= 2 && rides >= 4) hard.push(intervals(4))
  } else if (phase === 'Peak') {
    hard.push(short ? intervals(Math.min(6, 4 + weekInPhase)) : threshold(4))
    if ((scheme?.hard_peak ?? 2) >= 2 && rides >= 4) hard.push(short ? threshold(3) : intervals(5))
  } else if (phase === 'Taper') {
    hard.push(set('race_pace', 3, 5, 5, raceText, short))
  }

  // The long ride: its share of the week, and at least as long as the other rides would be when
  // the week is shared evenly and as the longest set
  const hardSeconds = overreaching ? hard.length * MIN_EASY : hard.reduce((sum, s) => sum + five(s.seconds), 0)
  const even = (target - hardSeconds) / Math.max(1, rides - hard.length)
  const longestSet = overreaching ? 0 : Math.max(0, ...hard.map((s) => five(s.seconds)))
  const cap = longCap(raceTime)
  const long = five(Math.min(cap, Math.max(longRideSeconds(target, phase, raceTime), even, longestSet)))
  const blocks = phase === 'Peak' && !short && !overreaching ? Math.max(1, Math.min(3, Math.floor((long * 0.35) / (20 * MINUTE)))) : 0
  add('long', long, `${t(long)} at ${easyText}${blocks ? `, with ${blocks} × 20 min at ${raceText} in the second half` : ''}`)

  if (overreaching) {
    notes.push(`Your form is ${Math.round(tsb!)} (overreaching): the hard sessions are recovery rides this week. Get back to them when you feel fresh.`)
    for (let i = 0; i < hard.length; i++) add('recovery', MIN_EASY, `${t(MIN_EASY)} at ${effort('recovery', 'a very easy effort')}`)
  } else {
    for (const s of hard) add(s.type, s.seconds, s.detail, undefined, s.minHardSeconds)
  }

  const easyRides = Math.max(0, rides - 1 - hard.length)
  const left = target - sessions.reduce((sum, s) => sum + s.volume, 0)
  // No easy ride longer than the long one
  const easy = five(Math.min(long, MAX_EASY, Math.max(MIN_EASY, left / Math.max(1, easyRides))))
  for (let i = 0; i < easyRides; i++) {
    const drills = phase === 'Base' && i === 0
    add('easy', easy, `${t(easy)} at ${easyText}${drills ? ', with 5 × 1 min at a high cadence' : ''}`, drills ? 'Endurance ride with cadence drills' : undefined)
  }
  if (hard.length && !overreaching) notes.push('Keep an easy ride or a day off between the hard sessions.')
  if (raceTime > 2.5 * HOUR && phase === 'Build' && weekInPhase === 0) notes.push('Practise eating and drinking on the long rides, as you will in the race.')
  return { sessions, notes, paceSource: source }
}

// ── Ticking sessions off ─────────────────────────────────────────────────────

/** A ride does a session when it lasts long enough for it. */
export function rideFits(session: Pick<SuggestedSession, 'minVolume'>, ride: FitActivity): boolean {
  return (ride.moving_seconds || 0) >= session.minVolume
}

/**
 * Whether a ride's heart rate shows it was a hard session, without its intensity set: long
 * enough at a hard heart rate, and not a much longer ride whose hills did that.
 */
export function rideShows(session: Pick<SuggestedSession, 'volume' | 'minVolume' | 'minHardSeconds'>, ride: FitActivity): boolean {
  if (!session.minHardSeconds || !ride.zone_seconds || ride.zones_estimated) return false
  if (!rideFits(session, ride) || ride.moving_seconds > session.volume * MOST_OF_SET) return false
  return ride.zone_seconds.slice(HARD_ZONE).reduce((sum, s) => sum + s, 0) >= session.minHardSeconds
}

/** How rides tick off sessions, to show under them. */
export const RIDE_MATCHING_TEXT =
  'A ride ticks off a session when it lasts at least 70% of an easy ride, 80% of a long ride or hard session, warm-up and ' +
  'cool-down included. A hard session also needs time at a high heart rate (zone 4 and up, for most of its blocks), or the ' +
  "ride's intensity set to tempo or interval."

export const CYCLING_PROFILE: SportProfile = {
  key: 'cycling',
  sports: new Set(['cycling']),
  volumeUnit: 'seconds',
  volumeOf: (a) => a.moving_seconds || 0,
  raceVolume: (_, raceSeconds) => raceSeconds,
  volumeNoun: 'time',
  volumeWord: 'cycling',
  pastParticiple: 'ridden',
  volumeText: rideTimeText,
  sessionsText: (count) => `${count} rides`,
  sessionWord: 'ride',
  longWord: 'long ride',
  pastTense: 'rode',
  matchingText: RIDE_MATCHING_TEXT,
  predicts: false,
  usesEfforts: false,
  minWeekVolume: MIN_RIDE_WEEK,
  minSessions: MIN_RIDES,
  maxSessions: MAX_RIDES,
  maxSessionVolume: MAX_EASY,
  baseRamp: 0.08,
  buildRamp: 0.06,
  lightWeekEvery: 4,
  lightWeekFactor: 0.75,
  taperFactors: [0.5, 0.65, 0.8],
  limits: CYCLING_LIMITS,
  presets: CYCLING_PRESETS,
  searchRamps: [0.06, 0.08, 0.12],
  searchStep: 30 * MINUTE,
  peakStep: 15 * MINUTE,
  maxPeakVolume: 18 * HOUR,
  balancedPeak: (_, raceSeconds) => balancedRidePeak(raceSeconds),
  usualCampaignWeeks: (_, raceSeconds) => usualRideWeeks(raceSeconds),
  longSessionVolume: (week, phase, _, raceSeconds) => longRideSeconds(week, phase, raceSeconds),
  buildWeek: buildRideWeek,
  fits: rideFits,
  shows: rideShows,
}
