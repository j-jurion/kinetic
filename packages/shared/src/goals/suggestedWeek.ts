// Suggested sessions for the current week of a campaign, shared by the web and mobile apps.
// Rule-based and computed from what is already known (the campaign's phase, the main goal's
// race pace, the recent volume and the form), so nothing is stored: the suggestions follow the
// training as it happens, and activities done this week tick their session off. What differs
// per sport (the numbers and the sessions themselves) comes from the main goal's sport profile
// (profiles/).

import { formatDuration, parseDate } from '../format/format'
import { campaignPeriod, campaignWeekStart, mainGoal } from './goals'
import { campaignPhases, effortSport, phaseOn, predictToday, raceSeconds as expectedRaceSeconds } from './campaignTools'
import { methodFor } from './predictionMethods'
import type { PredictionMethod } from './predictionMethods'
import type { PhaseName } from './campaignTools'
import { addDays, dayKey, fitnessSeries, formBand, isMultisport, startOfDay } from '../training/training'
import type { BestEffortRow, Campaign, CampaignScheme, Goal, TrainingActivity } from '../core/types'
import { canSuggest, profileFor, RUNNING_PROFILE } from './profiles'
import { HARD_SESSIONS } from './profiles/sessions'
import type { ProfileGoal, SportProfile } from './profiles'
import type { FitActivity, PaceSource } from './profiles/types'
import type { SessionDone, SessionSport, SessionType, SuggestedSession } from './profiles/sessions'

export { canSuggest } from './profiles'
export { HARD_SESSIONS, MATCH_SHARE, SESSION_LABELS } from './profiles/sessions'
export type { SessionDone, SessionSport, SessionType, SuggestedSession } from './profiles/sessions'
export { kmText } from './profiles/running'
export { profileFor } from './profiles'
import { RUN_MATCHING_TEXT } from './profiles/running'

/** Weeks before this one that the volume and the number of sessions come from. */
export const HISTORY_WEEKS = 4

/** A phase's weekly rise: the scheme's ramp in base weeks and 2 points less in build weeks. */
export function phaseRamp(
  phase: PhaseName,
  scheme: Pick<CampaignScheme, 'ramp'> | null,
  profile: Pick<SportProfile, 'baseRamp' | 'buildRamp'> = RUNNING_PROFILE,
): number {
  if (phase !== 'Base' && phase !== 'Build') return 0
  if (!scheme) return phase === 'Base' ? profile.baseRamp : profile.buildRamp
  return phase === 'Base' ? scheme.ramp : Math.max(0.03, scheme.ramp - 0.02)
}

/** Next week's volume from a level: up by the ramp, but not past the scheme's peak (a level above it holds). */
export function rampedVolume(level: number, ramp: number, peak: number | null): number {
  if (peak === null) return level * (1 + ramp)
  return level >= peak ? level : Math.min(peak, level * (1 + ramp))
}

/**
 * The weekly volume a scheme's build-up stops at, in the profile's unit; null when the scheme was
 * chosen for a sport with another unit (the campaign's main goal changed since).
 */
export function schemePeak(
  scheme: Pick<CampaignScheme, 'peak_weekly_meters' | 'peak_weekly_seconds'>,
  profile: Pick<SportProfile, 'volumeUnit'> = RUNNING_PROFILE,
): number | null {
  return (profile.volumeUnit === 'seconds' ? scheme.peak_weekly_seconds : scheme.peak_weekly_meters) ?? null
}

/** How runs tick off sessions (see SportProfile.matchingText for other sports). */
export const MATCHING_TEXT = RUN_MATCHING_TEXT

/**
 * Whether the week wants best efforts to take paces from: without a target time, a running goal
 * takes them from its predicted finish and a swim from its threshold pace. Rides go by heart rate.
 * A multisport race always does: its target says nothing about each sport.
 */
export function needsEfforts(goal: (ProfileGoal & Pick<Goal, 'target_seconds'>) | null): boolean {
  const uses = profileFor(goal)?.usesEfforts
  return uses === 'always' || (!!uses && !goal!.target_seconds)
}

/** Where to get the best efforts for a goal's suggestions: its sport's, or everyone's for a race of several. */
export const effortsPath = (goal: Pick<Goal, 'sport'>): string =>
  isMultisport(goal.sport) ? '/best-efforts' : `/best-efforts?sport=${encodeURIComponent(effortSport(goal.sport))}`

/** The profile a week or scheme is worded by: the main goal's, else running's. */
export const wordingProfile = (goal: ProfileGoal | null): SportProfile => profileFor(goal) ?? RUNNING_PROFILE

/** "4.2 of ≈ 30 km": done against planned, the unit once when both share it. */
export function progressText(doneVolume: number, plannedVolume: number, profile: Pick<SportProfile, 'volumeText'> = RUNNING_PROFILE): string {
  const done = profile.volumeText(doneVolume)
  const planned = profile.volumeText(plannedVolume)
  const unit = planned.slice(planned.lastIndexOf(' '))
  return `${done.endsWith(unit) ? done.slice(0, -unit.length) : done} of ≈ ${planned}`
}

export interface SuggestedWeek {
  kind: 'week'
  /** 1-based campaign week, and its first day and the day after its last. */
  week: number
  start: Date
  end: Date
  phase: PhaseName
  /** Planned volume this week, in the profile's unit: the sessions together. */
  plannedVolume: number
  /** Volume done this week so far, in the profile's sports. */
  doneVolume: number
  /** Average weekly volume of the HISTORY_WEEKS before. */
  baselineVolume: number
  sessions: SuggestedSession[]
  /** Activities this week that match no session. */
  extra: SessionDone[]
  /** Where the paces come from, or null without any (efforts in words instead). */
  paceSource: PaceSource
  /** Where they come from in words, when the profile has its own (see weekPaceText). */
  paceText?: string
  /** Planned and done volume per sport, in a week of several. */
  bySport?: { sport: SessionSport; planned: number; done: number }[]
  /** Why the week looks the way it does. */
  notes: string[]
}

/** Suggestions cannot be made: why, to show instead. */
export interface NoSuggestions {
  kind: 'none'
  reason: string
}

// ── History ──────────────────────────────────────────────────────────────────

/**
 * Volume in the profile's sports and the days with such an activity (or its sessions, for a
 * profile that counts them), per week of the HISTORY_WEEKS before `start`.
 */
export function volumeHistory(
  activities: TrainingActivity[],
  start: Date,
  profile: Pick<SportProfile, 'sports' | 'volumeOf' | 'sessionKey'> = RUNNING_PROFILE,
): { volume: number; days: number }[] {
  const weeks = Array.from({ length: HISTORY_WEEKS }, () => ({ volume: 0, days: new Set<string>() }))
  const from = addDays(start, -HISTORY_WEEKS * 7)
  for (const a of activities) {
    if (!profile.sports.has(a.sport)) continue
    const d = parseDate(a.date)
    if (!d || d < from || d >= start) continue
    const week = weeks[Math.floor((startOfDay(d).getTime() - from.getTime()) / (7 * 86400000))]
    if (!week) continue
    week.volume += profile.volumeOf(a)
    const key = profile.sessionKey ? profile.sessionKey(a) : dayKey(d)
    if (key !== null) week.days.add(key)
  }
  return weeks.map((w) => ({ volume: w.volume, days: w.days.size }))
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
  /** The campaign's chosen scheme (left out when it is for another sport's volume): its runs, ramp, peak volume and hard sessions. */
  scheme?: CampaignScheme | null
  /** Activities taken out of the campaign: they do not tick a session off. */
  excludedIds?: Set<number>
  /** Best efforts, for profiles that take paces from them (swimming's threshold pace). */
  efforts?: BestEffortRow[]
  /** Maximum heart rate (training overview thresholds), for profiles that go by heart rate. */
  maxHr?: number | null
  today?: Date
}

/**
 * The suggested sessions for the current week of a campaign, a week being 7 days from the
 * campaign's first day, following the profile of the main goal's sport:
 *
 * - The volume follows the phase: base weeks add the profile's base ramp and build weeks its
 *   build ramp to the average of the HISTORY_WEEKS before (every few weeks lighter), peak weeks
 *   hold it, and taper weeks come down from the volume before the taper.
 * - The number of sessions is the usual number of days with one lately, within the profile's.
 * - The profile plans the sessions from the phase (see profiles/running.ts).
 * - Paces come from the main goal's target, or else the predicted finish time.
 * - When the form is overreaching, the hard sessions become recovery sessions.
 * - Activities done this week tick off sessions: by their kind first, then by distance.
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
  const profile = profileFor(main)
  if (!profile) {
    return { kind: 'none', reason: noSuggestionsText(main) }
  }
  const goal = main!
  const raceMeters = goal.distance_meters!
  const phases = campaignPhases(campaign, goal)
  const phase = phaseOn(phases, today)
  if (!phase) return null
  const vol = profile.volumeText

  const week = period.week
  const start = campaignWeekStart(campaign, week)
  const end = addDays(start, 7)
  const raceDay = goal.date ? parseDate(goal.date) : null
  const raceWeek = raceDay ? raceDay >= start && raceDay < end : week === period.totalWeeks
  const notes: string[] = []
  const scheme = options.scheme && schemePeak(options.scheme, profile) !== null ? options.scheme : null
  const schemeMost = scheme && schemePeak(scheme, profile)

  // Paces
  const raceSeconds = goal.target_seconds || options.predictedSeconds || null
  let paceSource: PaceSource = goal.target_seconds ? 'target' : options.predictedSeconds ? 'prediction' : null

  // Volume
  const history = volumeHistory(activities, start, profile)
  const baseline = average(history.map((w) => w.volume))
  let target: number
  if (phase.name === 'Taper') {
    const taperStart = campaignWeekStart(campaign, phase.firstWeek)
    const before = average(volumeHistory(activities, taperStart, profile).map((w) => w.volume))
    const weeksToRace = period.totalWeeks - week
    const factors = profile.taperFactors
    const factor = factors[Math.min(weeksToRace, factors.length - 1)]
    target = before * factor
    notes.push(`Taper: about ${Math.round(factor * 100)}% of the ${vol(before)} a week before the taper, to arrive fresh.`)
  } else if (phase.name === 'Peak') {
    target = baseline
    notes.push(`Peak: hold the ${vol(baseline)} a week of the last ${HISTORY_WEEKS} weeks and make the sessions count.`)
  } else {
    const ramp = phaseRamp(phase.name, scheme, profile)
    if (week % profile.lightWeekEvery === 0) {
      target = baseline * profile.lightWeekFactor
      notes.push(
        `A lighter week: every ${ordinalWeek(profile.lightWeekEvery)} week drops to ${Math.round(profile.lightWeekFactor * 100)}% to absorb the training.`,
      )
    } else {
      target = rampedVolume(baseline, ramp, schemeMost)
      if (schemeMost !== null && baseline >= schemeMost) {
        notes.push(`${phase.name}: hold the ${vol(baseline)} a week of the last ${HISTORY_WEEKS} weeks, at or above the peak of your scheme.`)
      } else if (schemeMost !== null && target >= schemeMost) {
        notes.push(`${phase.name}: ${vol(target)}, the peak of your scheme.`)
      } else {
        notes.push(`${phase.name}: ${Math.round(ramp * 100)}% more than the ${vol(baseline)} a week of the last ${HISTORY_WEEKS} weeks.`)
      }
    }
  }
  // The taper comes down on purpose; any other week starts from a minimum
  const least = profile.minWeekVolume
  if (target < least && phase.name !== 'Taper') {
    if (baseline < least) notes.push(`Little ${profile.volumeWord} in the last ${HISTORY_WEEKS} weeks: start with ${vol(least)} and build from there.`)
    target = least
  }

  const { minSessions, maxSessions } = profile
  const activeDays = history.map((w) => w.days).filter((d) => d > 0)
  const count = scheme
    ? Math.min(maxSessions, Math.max(minSessions, scheme.runs_per_week))
    : Math.min(maxSessions, Math.max(minSessions, activeDays.length ? Math.round(median(activeDays)) : minSessions))

  // Form
  const series = fitnessSeries(activities, today)
  const tsb = series.length ? series[series.length - 1].tsb : null
  const overreaching = tsb !== null && formBand(tsb) === 'Overreaching' && !raceWeek

  // Sessions
  const planned = profile.buildWeek({
    goal,
    raceMeters,
    phase: phase.name,
    weekInPhase: week - phase.firstWeek,
    raceWeek,
    target,
    sessions: count,
    scheme,
    overreaching,
    tsb,
    raceSeconds,
    expectedSeconds: expectedRaceSeconds(goal) ?? 0,
    activities,
    maxHr: options.maxHr ?? null,
    efforts: options.efforts ?? [],
    weekStart: start,
    today,
  })
  const sessions = planned.sessions
  notes.push(...planned.notes)
  if (planned.paceSource) paceSource = planned.paceSource

  // This week's activities in the sport
  const excluded = options.excludedIds ?? new Set<number>()
  const thisWeek = activities
    .filter((a) => {
      const d = parseDate(a.date)
      return profile.sports.has(a.sport) && d && d >= start && d < end && !excluded.has(a.id) && !(a.parent_id !== null && excluded.has(a.parent_id))
    })
    .sort((a, b) => a.date.localeCompare(b.date))
  // Bricks and multisport races first: several activities that did one session together
  const joint = profile.joinSessions?.(sessions, thisWeek, activities) ?? []
  const joined = new Set(joint.flatMap((j) => j.ids))
  const { done, extra } = matchRuns(sessions, thisWeek.filter((a) => !joined.has(a.id)), profile)
  for (const j of joint) done[j.index] = j.done

  return {
    kind: 'week',
    week,
    start,
    end,
    phase: phase.name,
    plannedVolume: sessions.filter((s) => s.type !== 'race').reduce((s, x) => s + x.volume, 0),
    doneVolume: thisWeek.reduce((s, a) => s + profile.volumeOf(a), 0),
    baselineVolume: baseline,
    sessions: sessions.map((s, i) => ({ ...s, done: done[i] })),
    extra,
    paceSource,
    ...(planned.paceText ? { paceText: planned.paceText } : {}),
    ...(profile.sportOf ? { bySport: volumeBySport(sessions, thisWeek, profile) } : {}),
    notes,
  }
}

const SPORT_ORDER: SessionSport[] = ['swimming', 'cycling', 'running']

/** Planned and done volume per sport, for those with either. The race itself is not planned volume. */
function volumeBySport(sessions: Pick<SuggestedSession, 'sport' | 'volume' | 'parts'>[], activities: TrainingActivity[], profile: SportProfile) {
  return SPORT_ORDER.map((sport) => ({
    sport,
    planned: sessions
      .flatMap((s) => s.parts ?? (s.sport ? [{ sport: s.sport, volume: s.volume }] : []))
      .reduce((sum, p) => sum + (p.sport === sport ? p.volume : 0), 0),
    done: activities.reduce((sum, a) => sum + (profile.sportOf!(a.sport) === sport ? profile.volumeOf(a) : 0), 0),
  })).filter((s) => s.planned || s.done)
}

const SPORT_WORD: Record<SessionSport, string> = { swimming: 'Swim', cycling: 'Bike', running: 'Run' }

/** "Swim 45 min of 1:00 h": done against planned for each sport of a week of several. */
export const sportProgress = (week: Pick<SuggestedWeek, 'bySport'>, profile: Pick<SportProfile, 'volumeText'>): { sport: SessionSport; text: string }[] =>
  (week.bySport ?? []).map((s) => ({ sport: s.sport, text: `${SPORT_WORD[s.sport]} ${profile.volumeText(s.done)} of ${profile.volumeText(s.planned)}` }))

/** Why a campaign gets no suggestions, and what would give them. */
function noSuggestionsText(main: Goal | null): string {
  if (main && isMultisport(main.sport)) {
    return main.legs?.length
      ? 'Sessions are suggested for multisport races of swims, rides and runs; this one has another kind of leg.'
      : 'Set the distance of each leg on the main goal to get suggested sessions for each week.'
  }
  return 'Make a running, cycling or swimming race or PR over a distance, or a triathlon or duathlon, the main goal to get suggested sessions for each week.'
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
/** The sessions an activity names: a race by its kind (unless done easy), any other by its intensity. */
const sessionsOf = (run: Pick<TrainingActivity, 'kind' | 'intensity'>) =>
  KIND_SESSIONS[run.kind === 'race' && !EASY_INTENSITIES.has(run.intensity ?? '') ? 'race' : (run.intensity ?? '')]
const EASY_SESSIONS: SessionType[] = ['easy', 'shakeout', 'recovery']

const HARD_TYPES = [...HARD_SESSIONS]

type MatchRun = Pick<TrainingActivity, 'id' | 'name' | 'date' | 'kind' | 'intensity'> & FitActivity

/**
 * Which activity did which session: first those whose kind or intensity names a session (a
 * race, a tempo run), then the rest as a hard session their heart rate shows (the profile's
 * `shows`), or a long or an easy one. An activity only does a
 * session it fits (the profile's `fits`): far enough, and fast enough for a hard one. Those left
 * over are extra.
 */
export function matchRuns(
  sessions: Pick<SuggestedSession, 'type' | 'volume' | 'minVolume' | 'maxPace' | 'minHardSeconds' | 'sport'>[],
  runs: MatchRun[],
  profile: Pick<SportProfile, 'fits' | 'shows' | 'volumeOf'> = RUNNING_PROFILE,
): { done: (SessionDone | null)[]; extra: SessionDone[] } {
  const done: (SessionDone | null)[] = sessions.map(() => null)
  const take = (types: SessionType[], run: MatchRun, does: SportProfile['shows'] | SportProfile['fits'] = profile.fits): boolean => {
    for (const type of types) {
      const i = sessions.findIndex((s, j) => s.type === type && !done[j] && does!(s, run))
      if (i >= 0) {
        done[i] = { id: run.id, name: run.name, date: run.date, volume: profile.volumeOf(run) }
        return true
      }
    }
    return false
  }
  // Named activities first, so one without a name cannot take the session a named one was for.
  // One named as hard that does not fit its session does not count as an easy one either.
  const named = runs.filter((run) => sessionsOf(run))
  const unmatched = new Set(named.filter((run) => !take(sessionsOf(run), run)).map((run) => run.id))
  for (const run of runs) {
    if (sessionsOf(run)) continue
    const shown = !!profile.shows && take(HARD_TYPES, run, profile.shows)
    if (!shown && !take(['long', ...EASY_SESSIONS], run)) unmatched.add(run.id)
  }
  const extra = runs
    .filter((run) => unmatched.has(run.id))
    .map((run) => ({ id: run.id, name: run.name, date: run.date, volume: profile.volumeOf(run) }))
  return { done, extra }
}

/** Where a week's paces come from, to show under the sessions. */
export const weekPaceText = (week: Pick<SuggestedWeek, 'paceSource' | 'paceText'>, main: Pick<Goal, 'name' | 'target_seconds'> | null) =>
  week.paceText ?? paceSourceText(week.paceSource, main)

/** A week's pace source in words. */
export function paceSourceText(source: SuggestedWeek['paceSource'], main: Pick<Goal, 'name' | 'target_seconds'> | null): string {
  if (source === 'target' && main?.target_seconds) return `Paces from your target of ${formatDuration(main.target_seconds)} for ${main.name}.`
  if (source === 'prediction') return 'Paces from your predicted finish time; add a target time to the goal to train for that instead.'
  if (source === 'threshold') {
    return 'Paces from your threshold pace (critical swim speed), from your best 200 m and 400 m in the pool of the last 12 weeks; add a target time to the goal to train for that instead.'
  }
  if (source === 'power') return 'Watts from your FTP, estimated from your best 20 minutes of the last 6 weeks.'
  if (source === 'heart_rate') return 'Heart rates from your maximum heart rate; on a bike they say more than speed, which hills and wind change.'
  if (source === 'effort') return 'Ride with a heart-rate monitor to get heart rates to ride at.'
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
  maxHr: number | null = null,
): SuggestedWeek | NoSuggestions | null {
  const main = mainGoal(campaign.goals)
  // Only sports the predictions know (running) get a predicted finish to take paces from
  const predict = !!main && !main.target_seconds && !!efforts && !!profileFor(main)?.predicts
  const method = predict ? methodFor(main, activities, efforts, choice, today) : 'personal'
  const predictedSeconds = predict ? (predictToday(main, efforts, today, activities, undefined, method, tanda)?.seconds ?? null) : null
  return suggestedWeek(campaign, main, activities, {
    predictedSeconds,
    excludedIds,
    today,
    scheme: campaign.scheme ?? null,
    efforts: efforts ?? [],
    maxHr,
  })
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
