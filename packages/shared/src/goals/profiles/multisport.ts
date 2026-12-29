// The multisport profile: how campaigns towards a triathlon, a duathlon or another race of swims,
// rides and runs build up, and the sessions a week holds. It is made for one goal, from its legs,
// so a sprint and a full distance, or a duathlon without a swim, each get their own.
//
// Volume is moving time over the race's sports together, in seconds: an hour is the one thing a
// swim, a ride and a run have in common. How that time is shared moves a step a week from how you
// train now towards how long each leg takes in the race, with enough swimming to keep the feel
// for the water. Each sport rises within its own limit too, running the tightest, so more hours
// on the bike never hide a jump in running.
//
// Base is easy training with drills and strides, build adds hard sessions spread over the sports
// and every other week a brick (a run straight off the bike), peak has a brick at race effort
// every week, the taper keeps a few minutes at race effort, and race week is an easy session per
// sport and the race. Paces come per sport: the threshold pace in the water, power or heart rate
// on the bike, recent efforts on the run. No finish time is predicted.

import { formatTimeInput } from '../../format/time'
import { parseDate } from '../../format/format'
import { RIEGEL_EXPONENT } from '../../training/performance'
import { addDays } from '../../training/training'
import type { BestEffortRow, Goal, GoalLeg, TrainingActivity } from '../../core/types'
import type { PhaseName } from '../campaignTools'
import { raceSeconds as expectedRaceSeconds, USUAL_RACE_SPEED } from '../campaignTools'
import { goalLegs, legsText } from '../goals'
import { rideEfforts, rideTimeText } from './cycling'
import { paceRange, runPace, trainingPaces } from './running'
import { MATCH_SHARE } from './sessions'
import type { PlannedSession, SessionDone, SessionSport, SessionType, SuggestedSession } from './sessions'
import { swimPaceRange, swimPaces, thresholdPace } from './swimming'
import type { FitActivity, JointSession, SafetyLimits, SchemeKey, SchemePreset, SportProfile, WeekContext } from './types'

const MINUTE = 60
const HOUR = 3600

/** The sports a plan can train for, in the order a week lists them. */
const SPORTS: SessionSport[] = ['swimming', 'cycling', 'running']
/** The sport of a session an activity or leg counts for, or null for one that cannot be planned. */
export const sessionSport = (sport: string): SessionSport | null =>
  sport === 'trail_running' ? 'running' : (SPORTS.find((s) => s === sport) ?? null)

type PerSport = Record<SessionSport, number>
const perSport = (of: (sport: SessionSport) => number): PerSport => ({ swimming: of('swimming'), cycling: of('cycling'), running: of('running') })
const total = (v: PerSport) => v.swimming + v.cycling + v.running

/** Weekly training suggested without any in the weeks before. */
export const MIN_MULTISPORT_WEEK = 2.5 * HOUR
const LEAST_TAPER_WEEK = 1.25 * HOUR
export const MIN_MULTISPORT_SESSIONS = 3
export const MAX_MULTISPORT_SESSIONS = 10

export const MULTISPORT_PRESETS: Record<SchemeKey, SchemePreset> = {
  just_enough: { ramp: 0.06, extraSessions: 0, hard_build: 1, hard_peak: 2 },
  balanced: { ramp: 0.08, extraSessions: 1, hard_build: 2, hard_peak: 3 },
  with_margin: { ramp: 0.1, extraSessions: 2, hard_build: 3, hard_peak: 3 },
}

export const MULTISPORT_LIMITS: SafetyLimits = {
  maxLoadRatio: 1.5,
  cautionLoadRatio: 1.3,
  maxRamp: 0.1,
  steepRamp: 0.08,
  newGround: 1.25,
  balancedHistoryCap: 1.5,
  marginHistoryCap: 1.8,
}

/** The most each sport may take in a week against its last 4 weeks: running, with its impact, the least. */
export const SPORT_RISE: PerSport = { swimming: 1.35, cycling: 1.4, running: 1.15 }
/** What a sport hardly done lately may start with, and the least it gets in a week. */
const SPORT_START: PerSport = { swimming: 60 * MINUTE, cycling: 2 * HOUR, running: 60 * MINUTE }
const SPORT_LEAST: PerSport = { swimming: 30 * MINUTE, cycling: 60 * MINUTE, running: 40 * MINUTE }
/** The shortest session of each sport worth going out for. */
const SHORTEST: PerSport = { swimming: 30 * MINUTE, cycling: 45 * MINUTE, running: 25 * MINUTE }
/** A usual session, to share the sessions of a week over the sports. */
const USUAL: PerSport = { swimming: 45 * MINUTE, cycling: 75 * MINUTE, running: 45 * MINUTE }
/** Each week goes this far from the shares of the last 4 weeks to those of the race. */
export const SHARE_STEP = 0.35
/** Swimming gets at least this share, however short the swim: technique needs the practice. */
const LEAST_SWIM_SHARE = 0.18

/** Weekly peak of the Balanced build-up: 5 to 16 hours, more for longer races (sprint: 6:15 h, Olympic: 8:45 h). */
export function balancedMultisportPeak(raceSeconds: number): number {
  const quarter = 15 * MINUTE
  return Math.round(Math.min(16 * HOUR, Math.max(5 * HOUR, 4 * HOUR + 1.5 * raceSeconds)) / quarter) * quarter
}

/** The usual and the shortest sensible build-up for a race taking this long, in weeks. */
export function usualMultisportWeeks(raceSeconds: number): { usual: number; least: number } {
  if (raceSeconds <= 2 * HOUR) return { usual: 10, least: 6 }
  if (raceSeconds <= 4 * HOUR) return { usual: 12, least: 8 }
  if (raceSeconds <= 8 * HOUR) return { usual: 16, least: 12 }
  return { usual: 24, least: 16 }
}

const t = rideTimeText
/** Rounded to 5 minutes. */
const five = (seconds: number) => Math.round(seconds / 300) * 300
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x))

// ── Sharing the time ─────────────────────────────────────────────────────────

/** How long each sport takes in the race, its legs together at the sport's usual speed. */
export function legSeconds(legs: GoalLeg[]): PerSport {
  const seconds = perSport(() => 0)
  for (const leg of legs) {
    const sport = sessionSport(leg.sport)
    if (sport) seconds[sport] += leg.distance_meters / USUAL_RACE_SPEED[sport]
  }
  return seconds
}

/** The shares of a week's time training goes towards: those of the race, with a least share of swimming. */
export function raceShares(legs: GoalLeg[]): PerSport {
  const seconds = legSeconds(legs)
  const shares = perSport((s) => seconds[s] / total(seconds))
  if (!shares.swimming || shares.swimming >= LEAST_SWIM_SHARE) return shares
  const rest = (1 - LEAST_SWIM_SHARE) / (1 - shares.swimming)
  return perSport((s) => (s === 'swimming' ? LEAST_SWIM_SHARE : shares[s] * rest))
}

/**
 * A week's time per sport: a step from the shares of the last weeks (`lately`, weekly averages)
 * towards those of the race, each sport within its own rise. What one sport may not take goes to
 * the others; when none may take more, the week stays below its target.
 */
export function shareWeek(target: number, lately: PerSport, race: PerSport): { seconds: PerSport; held: SessionSport[] } {
  const inRace = SPORTS.filter((s) => race[s] > 0)
  const now = total(lately)
  const share = perSport((s) => (now ? lately[s] / now + SHARE_STEP * (race[s] - lately[s] / now) : race[s]))
  const most = perSport((s) => (race[s] ? Math.max(SPORT_START[s], lately[s] * SPORT_RISE[s]) : 0))
  // Light and taper weeks may hold less than every sport's least
  const least = perSport((s) => (race[s] ? SPORT_LEAST[s] : 0))
  const squeeze = Math.min(1, target / total(least))
  const fixed = new Map<SessionSport, number>()
  let seconds = perSport(() => 0)
  // Sports out of bounds are set to the bound, and the others share what is left
  for (let round = 0; round <= inRace.length; round++) {
    const open = inRace.filter((s) => !fixed.has(s))
    const left = target - [...fixed.values()].reduce((sum, x) => sum + x, 0)
    const openShare = open.reduce((sum, s) => sum + share[s], 0)
    seconds = perSport((s) => (fixed.has(s) ? fixed.get(s)! : open.includes(s) ? (left * share[s]) / openShare : 0))
    const over = open.filter((s) => seconds[s] > most[s])
    const under = open.filter((s) => seconds[s] < least[s] * squeeze)
    if (!over.length && !under.length) break
    if (over.length) over.forEach((s) => fixed.set(s, most[s]))
    else under.forEach((s) => fixed.set(s, least[s] * squeeze))
  }
  return { seconds, held: inRace.filter((s) => seconds[s] >= most[s] - 1 && lately[s] * SPORT_RISE[s] >= SPORT_START[s]) }
}

/**
 * Sessions per sport: one each and as many as keep them within the sport's longest (`caps`), the
 * others where they are the longest, none shorter than worth it.
 */
export function shareSessions(count: number, seconds: PerSport, caps: PerSport): PerSport {
  const sessions = perSport((s) => (seconds[s] > 0 ? Math.max(1, Math.ceil(seconds[s] / caps[s] - 0.05)) : 0))
  while (total(sessions) < count) {
    const next = SPORTS.filter((s) => sessions[s] && seconds[s] / (sessions[s] + 1) >= SHORTEST[s]).sort(
      (a, b) => seconds[b] / sessions[b] / USUAL[b] - seconds[a] / sessions[a] / USUAL[a],
    )[0]
    if (!next) break
    sessions[next]++
  }
  return sessions
}

/** Average weekly time per sport in the 4 weeks before a day. */
function lately(activities: TrainingActivity[], start: Date): PerSport {
  const from = addDays(start, -28)
  const sum = perSport(() => 0)
  for (const a of activities) {
    const sport = sessionSport(a.sport)
    const d = sport && parseDate(a.date)
    if (sport && d && d >= from && d < start) sum[sport] += (a.moving_seconds || 0) / 4
  }
  return sum
}

/** The longest a session of each sport gets: near what the leg takes, more for short legs, less for very long ones. */
const longRideCap = (leg: number) => clamp(HOUR + 0.9 * leg, 1.5 * HOUR, 5 * HOUR)
const longRunCap = (leg: number) => clamp(30 * MINUTE + leg, HOUR, 2.5 * HOUR)
const longSwimCap = (leg: number) => clamp(35 * MINUTE + 0.75 * leg, 45 * MINUTE, 1.5 * HOUR)
const sessionCaps = (legs: PerSport): PerSport => ({ swimming: longSwimCap(legs.swimming), cycling: longRideCap(legs.cycling), running: longRunCap(legs.running) })
/** Share of a sport's time that goes to its long session, by how many sessions share it. */
const LONG_SHARE = [1, 1, 0.6, 0.45, 0.4]

/** A long session and the easy ones of `seconds` over `count` sessions. */
function longAndEasy(seconds: number, count: number, cap: number, shortest: number): { long: number; easy: number[] } {
  if (count < 1) return { long: 0, easy: [] }
  const long = five(clamp(seconds * LONG_SHARE[Math.min(count, LONG_SHARE.length - 1)], shortest, cap))
  const easy = count > 1 ? five(clamp((seconds - long) / (count - 1), shortest, long)) : 0
  return { long, easy: Array.from({ length: count - 1 }, () => easy) }
}

// ── Paces ────────────────────────────────────────────────────────────────────

/** Weeks of best efforts that say how fast you run now. */
const RUN_EFFORT_WEEKS = 12

/** The 10 km time the best running effort of the last weeks stands for (3 km to a half marathon), or null without one. */
export function recentTenK(efforts: BestEffortRow[], today: Date): number | null {
  const from = addDays(today, -RUN_EFFORT_WEEKS * 7)
  let best: number | null = null
  for (const e of efforts) {
    if (sessionSport(e.sport) !== 'running' || e.distance_meters < 2999 || e.distance_meters > 21200) continue
    const d = parseDate(e.date)
    if (!d || d < from || d > today) continue
    const seconds = e.duration_seconds * (10000 / e.distance_meters) ** RIEGEL_EXPONENT
    if (best === null || seconds < best) best = seconds
  }
  return best
}

/** Seconds per 100 m a swim goes at without a threshold pace, rest included. */
const PLAIN_SWIM_PACE = 150
const SWIM_WARM_UP = 300

/** What to swim, ride and run at, and where that comes from, in words. */
function efforts(ctx: WeekContext, legs: GoalLeg[]) {
  const seconds = legSeconds(legs)
  const meters = (sport: SessionSport) => Math.max(0, ...legs.filter((l) => sessionSport(l.sport) === sport).map((l) => l.distance_meters))
  const css = seconds.swimming ? thresholdPace(ctx.efforts, ctx.today) : null
  const swim = css === null ? null : swimPaces(css, meters('swimming'))
  // The bike leg is ridden at what the whole race allows: there is a run to come
  const ride = rideEfforts(ctx.activities, ctx.maxHr, ctx.expectedSeconds, ctx.today)
  const tenK = seconds.running ? recentTenK(ctx.efforts, ctx.today) : null
  const runPaces = tenK === null ? null : trainingPaces(tenK / 10, 10000)
  // Off the bike a run goes a little slower than fresh legs could, the more so the longer it is.
  // Efforts mostly come from training, below what a race gets out of you, which makes up for some
  const open = tenK === null ? 0 : (tenK / 10) * (meters('running') / 10000) ** (RIEGEL_EXPONENT - 1)
  const tired = meters('running') > 25000 ? [1.05, 1.12] : [1, 1.05]

  const sources: string[] = []
  if (seconds.swimming) sources.push(css === null ? 'Swim a fast 200 m and 400 m in the pool to get paces for the swims.' : 'Swim paces from your best 200 m and 400 m in the pool of the last 12 weeks.')
  if (seconds.cycling) {
    sources.push(
      ride.source === 'power'
        ? 'Watts from your best 20 minutes on the bike of the last 6 weeks.'
        : ride.source === 'heart_rate'
          ? 'Heart rates on the bike from your maximum heart rate.'
          : 'Ride with a heart-rate monitor to get heart rates to ride at.',
    )
  }
  if (seconds.running) sources.push(tenK === null ? 'Run a fast 5 km to get paces for the runs.' : 'Run paces from your best effort of the last 12 weeks.')

  return {
    text: sources.join(' '),
    /** Metres swum in this time, rest included, to 100 m. */
    swimMeters: (time: number) => Math.round(time / (css === null ? PLAIN_SWIM_PACE : css + 15)) * 100,
    swim: (which: keyof ReturnType<typeof swimPaces>, words: string) => (swim ? swimPaceRange(...swim[which]) : words),
    ride: ride.text,
    run: (which: 'easy' | 'threshold' | 'interval' | 'recovery', words: string) => (runPaces ? paceRange(...runPaces[which]) : words),
    raceRun: runPaces ? paceRange(open * tired[0], open * tired[1]) : 'race effort',
    /** The slowest average that still says a run was hard, or null without paces. */
    hardRunPace: runPaces ? runPaces.easy[0] : null,
  }
}

// ── The week ─────────────────────────────────────────────────────────────────

/** Whether a run leg comes right after a ride: only then a brick makes sense. */
const hasBrick = (legs: GoalLeg[]) => legs.some((l, i) => i > 0 && sessionSport(l.sport) === 'running' && sessionSport(legs[i - 1].sport) === 'cycling')

/** Time at a hard heart rate that shows a set was done, as a share of its work. */
const HARD_SHARE = 0.7

function buildMultisportWeek(ctx: WeekContext, legs: GoalLeg[]): ReturnType<SportProfile['buildWeek']> {
  const { goal, phase, weekInPhase, raceWeek, scheme, overreaching, tsb } = ctx
  const notes: string[] = []
  const at = efforts(ctx, legs)
  const inRace = legSeconds(legs)
  const race = raceShares(legs)
  const before = lately(ctx.activities, ctx.weekStart)
  // After weeks without training a taper has nothing to come down from: still a little of each sport
  const { seconds, held } = shareWeek(Math.max(ctx.target, LEAST_TAPER_WEEK), before, race)
  const easySwim = at.swim('easy', 'an easy, relaxed effort')
  const easyRide = at.ride('easy', 'an easy, conversational effort')
  const easyRun = at.run('easy', 'an easy, conversational effort')
  const raceRide = at.ride('race', 'race effort')

  const sessions: PlannedSession[] = []
  const add = (sport: SessionSport, type: SessionType, title: string, time: number, detail: string, extra: Partial<PlannedSession> = {}) => {
    const volume = five(time)
    sessions.push({ type, sport, title, volume, detail, minVolume: volume * MATCH_SHARE[type], maxPace: null, ...extra })
  }
  const swimText = (time: number) => `${t(five(time))}, about ${at.swimMeters(five(time))} m`

  // How time is moving between the sports, when it still has a way to go
  const now = total(before)
  const behind = now ? SPORTS.filter((s) => race[s] - before[s] / now > 0.1).sort((a, b) => race[b] - before[b] / now - (race[a] - before[a] / now))[0] : undefined
  if (behind && !raceWeek && phase !== 'Taper') {
    notes.push(
      `Time moves towards ${behind} step by step: ${Math.round((before[behind] / now) * 100)}% of your last 4 weeks, on the way to ${Math.round(race[behind] * 100)}%, about what the race asks.`,
    )
  }

  const caps = sessionCaps(inRace)

  if (raceWeek) {
    const count = shareSessions(Math.max(1, ctx.sessions - 1), seconds, caps)
    for (const s of SPORTS) {
      const each = clamp(seconds[s] / Math.max(1, count[s]), 20 * MINUTE, USUAL[s])
      for (let i = 0; i < count[s]; i++) {
        // The last ride or run opens the legs
        const last = i === count[s] - 1
        const time = five(each)
        if (s === 'swimming') add(s, 'easy', 'Easy swim', time, `${swimText(time)} at ${easySwim}${last ? ', with 4 × 50 m at race effort' : ''}`)
        else if (s === 'cycling') add(s, last ? 'shakeout' : 'easy', last ? 'Leg opener ride' : 'Easy ride', time, `${t(time)} at ${easyRide}${last ? ', with 4 × 1 min fast' : ''}`)
        else add(s, 'easy', 'Easy run', time, `${t(time)} at ${easyRun}${last ? ', with 4 × 20 s strides' : ''}`)
      }
    }
    const targetText = goal.target_seconds ? `, target ${formatTimeInput(goal.target_seconds)}` : ''
    sessions.push({ type: 'race', title: goal.name, volume: ctx.expectedSeconds, detail: `${legsText(legs)}${targetText}`, minVolume: 0, maxPace: null })
    notes.push('Race week: keep it short and easy; the work is done.')
    return { sessions, notes, paceText: at.text }
  }

  const count = shareSessions(ctx.sessions, seconds, caps)

  // The brick, every other week in the build and every week in the peak
  const brick = hasBrick(legs) && !overreaching && (phase === 'Peak' || (phase === 'Build' && weekInPhase % 2 === 0))

  // Which sports go hard, and how many: at most half the week's sessions. A brick at race
  // effort is one, and the hard ride of a peak week. In the build the ride and the run take turns
  const wanted = phase === 'Build' ? (scheme?.hard_build ?? 2) : phase === 'Peak' ? (scheme?.hard_peak ?? 3) : phase === 'Taper' ? 1 : 0
  const allowed = Math.min(wanted, Math.max(1, Math.floor(total(count) / 2))) - (brick && phase === 'Peak' ? 1 : 0)
  const order: SessionSport[] =
    phase === 'Taper'
      ? ['cycling', 'running', 'swimming']
      : phase === 'Peak' && brick
        ? ['swimming', 'running', 'cycling']
        : weekInPhase % 2 === 0
          ? ['cycling', 'swimming', 'running']
          : ['running', 'swimming', 'cycling']
  // The long ride and the long run stay easy, so going hard takes another one next to them
  const hard = new Set(order.filter((s) => count[s] >= (s === 'swimming' ? 1 : 2)).slice(0, Math.max(0, allowed)))

  // ── Swims
  if (count.swimming) {
    const time = five(clamp(seconds.swimming / count.swimming, 20 * MINUTE, caps.swimming))
    let left = count.swimming
    if (hard.has('swimming')) {
      left--
      const all = at.swimMeters(time)
      if (overreaching) add('swimming', 'recovery', 'Recovery swim', time, `${swimText(time)} at ${at.swim('recovery', 'a very easy effort')}`)
      else {
        const specific = phase !== 'Build'
        const rep = specific && all >= 1500 ? 200 : 100
        const reps = clamp(Math.round(((all - SWIM_WARM_UP) * 0.55) / rep), 3, specific ? 10 : 16)
        const pace = specific ? at.swim('race', 'race effort') : at.swim('threshold', 'a hard but even effort')
        add(
          'swimming',
          specific ? 'race_pace' : 'tempo',
          specific ? 'Race-pace swim set' : 'Threshold swim set',
          time,
          `${SWIM_WARM_UP} m easy, then ${reps} × ${rep} m at ${pace} with ${rep === 200 ? 20 : 15} s rest, the rest easy: about ${all} m`,
        )
      }
    }
    for (let i = 0; i < left; i++) {
      const drills = phase === 'Base' && i === 0
      add('swimming', 'easy', drills ? 'Technique swim' : 'Easy swim', time, `${swimText(time)} at ${easySwim}${drills ? ', with 8 × 50 m technique drills' : ''}`)
    }
  }

  // ── Rides
  let brickRun = 0
  if (count.cycling) {
    let left = seconds.cycling
    let rides = count.cycling
    if (hard.has('cycling')) {
      rides--
      const [reps, minutes, rest] = phase === 'Taper' ? [3, 5, 5] : [clamp(Math.round((seconds.cycling * 0.2) / (10 * MINUTE)), 2, 4), 10, 5]
      const time = five((25 + reps * minutes + (reps - 1) * rest) * MINUTE)
      const pace = phase === 'Taper' ? raceRide : at.ride('threshold', 'a comfortably hard effort')
      left -= time
      if (overreaching) add('cycling', 'recovery', 'Recovery ride', SHORTEST.cycling, `${t(SHORTEST.cycling)} at ${at.ride('recovery', 'a very easy effort')}`)
      else {
        add(
          'cycling',
          phase === 'Taper' ? 'race_pace' : 'tempo',
          phase === 'Taper' ? 'Race-effort ride' : 'Threshold ride',
          time,
          `15 min easy, ${reps} × ${minutes} min at ${pace} with ${rest} min easy between, 10 min easy`,
          { minHardSeconds: phase === 'Taper' ? undefined : reps * minutes * MINUTE * HARD_SHARE },
        )
      }
    }
    if (brick) {
      rides--
      // With no other ride left it is the long one
      const ride = five(rides > 0 ? clamp(left * 0.4, SHORTEST.cycling, 1.5 * HOUR) : clamp(left, SHORTEST.cycling, caps.cycling))
      left -= ride
      const peak = phase === 'Peak'
      // At race effort for at most half of each leg: enough to learn it, and to get over it in days
      const runLeg = inRace.running / legs.filter((l) => sessionSport(l.sport) === 'running').length
      brickRun = five(clamp(seconds.running * 0.2, 10 * MINUTE, Math.min(runLeg / 2, (peak ? 40 : 25) * MINUTE)))
      const work = five(clamp(ride * 0.4, 10 * MINUTE, Math.min(inRace.cycling / 2, HOUR)))
      const detail = peak
        ? `Ride ${t(ride)}, the last ${t(work)} at ${raceRide}, then run ${t(brickRun)} at ${at.raceRun} within minutes`
        : `Ride ${t(ride)} at ${easyRide}, then run ${t(brickRun)} at ${easyRun} within minutes, to get used to running on tired legs`
      sessions.push({
        type: 'brick',
        title: peak ? 'Race-effort brick' : 'Brick: ride and run',
        volume: ride + brickRun,
        detail,
        minVolume: (ride + brickRun) * MATCH_SHARE.brick,
        maxPace: null,
        parts: [
          { sport: 'cycling', volume: ride },
          { sport: 'running', volume: brickRun },
        ],
      })
    }
    const { long, easy } = longAndEasy(left, rides, caps.cycling, SHORTEST.cycling)
    if (long) add('cycling', 'long', 'Long ride', long, `${t(long)} at ${easyRide}`)
    easy.forEach((time, i) => {
      const drills = phase === 'Base' && i === 0
      add('cycling', 'easy', 'Easy ride', time, `${t(time)} at ${easyRide}${drills ? ', with 5 × 1 min at a high cadence' : ''}`)
    })
  }

  // ── Runs
  if (count.running) {
    let left = seconds.running - brickRun
    let runs = count.running
    if (hard.has('running')) {
      runs--
      if (overreaching) {
        const time = five(clamp(left / count.running, SHORTEST.running, 40 * MINUTE))
        left -= time
        add('running', 'recovery', 'Recovery run', time, `${t(time)} at ${at.run('recovery', 'a very easy effort')}`)
      } else {
        const peak = phase === 'Peak'
        const work = phase === 'Taper' ? 10 : clamp(Math.round((seconds.running * 0.2) / 300) * 5, 10, 30)
        // Races up to about an Olympic distance want speed in the peak
        const intervals = peak && inRace.running <= 1.1 * HOUR
        const reps = clamp(Math.round(work / 4), 3, 6)
        const time = five((20 + (intervals ? reps * 4 + (reps - 1) * 2 : work)) * MINUTE)
        left -= time
        add(
          'running',
          intervals ? 'intervals' : phase === 'Taper' ? 'race_pace' : 'tempo',
          intervals ? 'Interval run' : phase === 'Taper' ? 'Race-pace run' : 'Tempo run',
          time,
          intervals
            ? `10 min easy, ${reps} × 4 min at ${at.run('interval', 'a hard but even effort')} with 2 min jogging, 10 min easy`
            : `10 min easy, ${work} min at ${phase === 'Taper' ? at.raceRun : at.run('threshold', 'a comfortably hard effort')}, 10 min easy`,
          { maxPace: at.hardRunPace, minHardSeconds: (intervals ? reps * 4 : work) * MINUTE * HARD_SHARE },
        )
      }
    }
    const { long, easy } = longAndEasy(left, runs, caps.running, SHORTEST.running)
    if (long) add('running', 'long', 'Long run', long, `${t(long)} at ${easyRun}`)
    easy.forEach((time, i) => {
      const strides = phase === 'Base' && i === 0
      add('running', 'easy', strides ? 'Easy run with strides' : 'Easy run', time, `${t(time)} at ${easyRun}${strides ? ', then 6 × 20 s strides' : ''}`)
    })
  }

  if (overreaching) notes.push(`Your form is ${Math.round(tsb!)} (overreaching): the hard sessions are easy ones this week. Get back to them when you feel fresh.`)
  else if (hard.size || brick) notes.push(`Keep an easy day between the hard sessions${race.swimming ? '; an easy swim fits on any day' : ''}.`)
  if (held.includes('running') && phase !== 'Taper') notes.push(`Running rises at most ${Math.round((SPORT_RISE.running - 1) * 100)}% over your last 4 weeks, to spare the legs.`)
  if (phase === 'Build' && weekInPhase === 0) {
    if (race.swimming) notes.push('Swim in open water now and then from here on, in what you will wear on race day.')
    if (ctx.expectedSeconds > 2.5 * HOUR) notes.push('Practise eating and drinking on the long rides, as you will in the race.')
  }
  return { sessions, notes, paceText: at.text }
}

// ── Ticking sessions off ─────────────────────────────────────────────────────

/** A run follows a ride as one session when it starts within this long of the ride's end. */
export const BRICK_GAP = 30 * MINUTE
/** The least of each part of a brick that must be done. */
const PART_SHARE = 0.7

const startOf = (a: TrainingActivity) => parseDate(a.date)!.getTime() / 1000
/** Recorded durations can be broken: one far beyond the moving time does not count. */
const endOf = (a: TrainingActivity) => startOf(a) + (a.duration_seconds < 2 * a.moving_seconds ? Math.max(a.duration_seconds, a.moving_seconds) : a.moving_seconds)

/** Activities done as one: the legs of a multisport event, or each started soon after the one before. */
function chains(activities: TrainingActivity[]): TrainingActivity[][] {
  const out: TrainingActivity[][] = []
  for (const a of [...activities].sort((x, y) => x.date.localeCompare(y.date))) {
    const chain = out[out.length - 1]
    const last = chain?.[chain.length - 1]
    const same = !!last && last.parent_id !== null && last.parent_id === a.parent_id
    if (last && (same || (last.parent_id === a.parent_id && startOf(a) - endOf(last) <= BRICK_GAP))) chain.push(a)
    else out.push([a])
  }
  return out.filter((c) => c.length > 1)
}

/** The bricks and the race among a week's activities: sessions done by several activities together. */
function joinSessions(sessions: PlannedSession[], week: TrainingActivity[], all: TrainingActivity[], legs: GoalLeg[]): JointSession[] {
  const joint: JointSession[] = []
  const open = chains(week)
  const doneBy = (parts: TrainingActivity[]): SessionDone => {
    const parent = parts[0].parent_id === null ? undefined : all.find((a) => a.id === parts[0].parent_id)
    const first = parent ?? parts[0]
    return {
      id: parts[0].parent_id ?? first.id,
      name: parent ? parent.name : parts.map((a) => a.name).join(' + '),
      date: first.date,
      volume: parts.reduce((sum, a) => sum + (a.moving_seconds || 0), 0),
    }
  }
  sessions.forEach((session, index) => {
    if (session.type !== 'race' && session.type !== 'brick') return
    for (const [i, chain] of open.entries()) {
      let parts: TrainingActivity[] | null = null
      if (session.type === 'race') {
        const sports = new Set(chain.map((a) => sessionSport(a.sport)))
        if (chain.length >= legs.length && legs.every((l) => sports.has(sessionSport(l.sport)))) parts = chain
      } else {
        const enough = (a: TrainingActivity | undefined, part: { sport: SessionSport; volume: number }) =>
          !!a && sessionSport(a.sport) === part.sport && a.moving_seconds >= part.volume * PART_SHARE
        const at = chain.findIndex((a, j) => enough(a, session.parts![0]) && enough(chain[j + 1], session.parts![1]))
        // All legs of an event go with it; around a brick of your own the others count for themselves
        if (at >= 0) parts = chain[at].parent_id !== null ? chain : chain.slice(at, at + 2)
      }
      if (!parts) continue
      joint.push({ index, ids: parts.map((a) => a.id), done: doneBy(parts) })
      open.splice(i, 1)
      break
    }
  })
  return joint
}

/** An activity does a session of its sport when it lasts long enough, and a run a hard one when it was fast enough. */
export function multisportFits(session: Pick<SuggestedSession, 'minVolume' | 'maxPace' | 'sport'>, activity: FitActivity): boolean {
  if (!session.sport || sessionSport(activity.sport ?? '') !== session.sport) return false
  if ((activity.moving_seconds || 0) < session.minVolume) return false
  const pace = session.maxPace === null ? null : runPace(activity)
  return pace === null || pace <= session.maxPace!
}

/** The app's heart-rate zones from Z4 up count as hard. */
const HARD_ZONE = 3
/** A ride or run this much longer than a set is no longer that set. */
const MOST_OF_SET = 1.5

/**
 * Whether an activity without a set intensity shows it was this hard session: a ride or run by
 * its time at a hard heart rate. A swim only has to be long enough, as watches measure little
 * in the water.
 */
export function multisportShows(session: Pick<SuggestedSession, 'volume' | 'minVolume' | 'minHardSeconds' | 'sport'>, activity: FitActivity): boolean {
  if (!multisportFits({ ...session, maxPace: null }, activity)) return false
  if (session.sport === 'swimming') return true
  if (!session.minHardSeconds || !activity.zone_seconds || activity.zones_estimated) return false
  if (activity.moving_seconds > session.volume * MOST_OF_SET) return false
  return activity.zone_seconds.slice(HARD_ZONE).reduce((sum, s) => sum + s, 0) >= session.minHardSeconds
}

export const MULTISPORT_MATCHING_TEXT =
  'A swim, ride or run ticks off a session of its sport when it lasts at least 70% of an easy session, 80% of a long or hard ' +
  'one. A hard ride or run also needs time at a high heart rate (zone 4 and up), or its intensity set to tempo or interval. ' +
  'A brick is a run started within 30 minutes of the ride, or a multisport activity.'

/** An activity shorter than this does not count towards how many sessions a week you do. */
const COUNTED_SESSION = 15 * MINUTE

// ── The profile ──────────────────────────────────────────────────────────────

/** The profile for a race with these legs, or null when it has a leg no training can be planned for. */
export function multisportProfile(goal: Pick<Goal, 'sport' | 'distance_meters'> & Partial<Pick<Goal, 'legs' | 'kind' | 'target_seconds'>>): SportProfile | null {
  const legs = goalLegs(goal)
  if (!legs?.length || !legs.every((l) => sessionSport(l.sport) && l.distance_meters > 0)) return null
  const race = raceShares(legs)
  const inRace = legSeconds(legs)
  const sports = new Set<string>(SPORTS.filter((s) => race[s] > 0))
  if (sports.has('running')) sports.add('trail_running')

  /** The long session of a week near the race: the long ride, or the long run without one. */
  const longest = (week: number, phase: PhaseName) => {
    const share = phase === 'Base' ? 0.5 : 0.6
    return five(
      race.cycling
        ? clamp(week * race.cycling * share, SHORTEST.cycling, longRideCap(inRace.cycling))
        : clamp(week * race.running * share, SHORTEST.running, longRunCap(inRace.running)),
    )
  }

  return {
    key: 'multisport',
    sports,
    volumeUnit: 'seconds',
    volumeOf: (a) => a.moving_seconds || 0,
    raceVolume: (_, raceSeconds) => raceSeconds,
    volumeNoun: 'time',
    volumeWord: 'training',
    pastParticiple: 'trained',
    volumeText: rideTimeText,
    sessionsText: (count) => `${count} sessions`,
    sessionWord: 'session',
    longWord: 'longest session',
    pastTense: 'trained',
    matchingText: MULTISPORT_MATCHING_TEXT,
    predicts: false,
    noPredictionText: 'No finish times are projected for multisport races.',
    // The target is of the whole race, so the paces per sport always come from efforts
    usesEfforts: 'always',
    minWeekVolume: MIN_MULTISPORT_WEEK,
    minSessions: MIN_MULTISPORT_SESSIONS,
    maxSessions: MAX_MULTISPORT_SESSIONS,
    maxSessionVolume: 2.25 * HOUR,
    baseRamp: 0.08,
    buildRamp: 0.06,
    lightWeekEvery: 4,
    lightWeekFactor: 0.75,
    taperFactors: [0.45, 0.65, 0.8],
    limits: MULTISPORT_LIMITS,
    presets: MULTISPORT_PRESETS,
    searchRamps: [0.06, 0.08, 0.1],
    searchStep: 30 * MINUTE,
    peakStep: 15 * MINUTE,
    maxPeakVolume: 20 * HOUR,
    balancedPeak: (_, raceSeconds) => balancedMultisportPeak(raceSeconds),
    usualCampaignWeeks: (_, raceSeconds) => usualMultisportWeeks(raceSeconds || (expectedRaceSeconds({ ...goal, target_seconds: null }) ?? 0)),
    longSessionVolume: (week, phase) => longest(week, phase),
    buildWeek: (ctx) => buildMultisportWeek(ctx, legs),
    fits: multisportFits,
    shows: multisportShows,
    sportOf: (sport) => {
      const s = sessionSport(sport)
      return s && race[s] ? s : null
    },
    // Two sports on one day are two sessions; the legs of one race are one
    sessionKey: (a) => ((a.moving_seconds || 0) < COUNTED_SESSION && a.parent_id === null ? null : String(a.parent_id ?? a.id)),
    joinSessions: (sessions, week, all) => joinSessions(sessions, week, all, legs),
  }
}
