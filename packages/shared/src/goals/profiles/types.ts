// What the campaign suggestions (weekly sessions, schemes, campaign lengths) need to know about a
// sport. The suggestions themselves are the same for every sport; a profile holds the numbers
// and the sessions that differ. A campaign follows the profile of its main goal's sport.

import type { PhaseName } from '../campaignTools'
import type { BestEffortRow, CampaignScheme, Goal, TrainingActivity } from '../../core/types'
import type { PlannedSession, SessionDone, SessionSport, SuggestedSession } from './sessions'

export type SchemeKey = CampaignScheme['key']

/** How a scheme trains, before the search or the distance sets its peak. */
export interface SchemePreset {
  ramp: number
  /** Sessions a week on top of the usual number lately. */
  extraSessions: number
  hard_build: number
  hard_peak: number
}

/** Limits a build-up stays within, and from where it gets a warning. */
export interface SafetyLimits {
  /** The most a week may weigh against the 4 weeks before it (acute:chronic workload ratio). */
  maxLoadRatio: number
  /** From this ratio a week is a jump worth a warning. */
  cautionLoadRatio: number
  /** The fastest weekly rise a scheme may plan. */
  maxRamp: number
  /** Ramps above this count as steep. */
  steepRamp: number
  /** A peak this much above the most ever done in 4 weeks gets a warning. */
  newGround: number
  /** Peaks stay within these multiples of the most ever done in 4 weeks (or done now). */
  balancedHistoryCap: number
  marginHistoryCap: number
}

/** What a profile gets to plan the sessions of a week; the volume is already worked out. */
export interface WeekContext {
  goal: Goal
  raceMeters: number
  phase: PhaseName
  /** 0 in the phase's first week. */
  weekInPhase: number
  raceWeek: boolean
  /** The week's planned volume, in the profile's unit. */
  target: number
  /** Sessions this week. */
  sessions: number
  scheme: CampaignScheme | null
  /** Form says overreaching: hard sessions become recovery. */
  overreaching: boolean
  tsb: number | null
  /** Race time to take the paces from (the target, else the prediction), or null. */
  raceSeconds: number | null
  /** How long the race takes: the target, else the distance at the sport's usual speed. */
  expectedSeconds: number
  /** All activities, and the maximum heart rate, for profiles that take efforts from them. */
  activities: TrainingActivity[]
  maxHr: number | null
  /** Best efforts, for profiles that take paces from them; may be empty. */
  efforts: BestEffortRow[]
  /** The week's first day. */
  weekStart: Date
  today: Date
}

/** A session several activities did together: its place in the week, and those activities. */
export interface JointSession {
  index: number
  ids: number[]
  done: SessionDone
}

/** Where a week's paces or efforts come from; `effort`: nowhere, they are in words. */
export type PaceSource = 'target' | 'prediction' | 'threshold' | 'power' | 'heart_rate' | 'effort' | null

export interface SportProfile {
  key: string
  /** The activity sports whose volume counts for this sport. */
  sports: ReadonlySet<string>
  /**
   * What volume is counted in: metres where a kilometre always asks about the same, seconds of
   * moving time where it does not. Every volume of the profile, and of the weeks and schemes
   * made with it, is in this unit.
   */
  volumeUnit: 'meters' | 'seconds'
  /** The volume of one activity. */
  volumeOf(activity: Pick<TrainingActivity, 'distance_meters' | 'moving_seconds'>): number
  /** The volume of the race itself: its distance, or how long it takes (`seconds`). */
  raceVolume(raceMeters: number, seconds: number): number
  /** What the volume measures, in words: "weekly distance". */
  volumeNoun: 'distance' | 'time'
  /** The volume in words: "running" in "Little running in the last 4 weeks". */
  volumeWord: string
  /** "run" in "more than you have ever run". */
  pastParticiple: string
  /** "11.5 km" */
  volumeText(volume: number): string
  /** "4 runs" */
  sessionsText(count: number): string
  /** One session: "run" */
  sessionWord: string
  /** The week's longest session: "long run" */
  longWord: string
  /** Past tense of doing the sport: "ran" */
  pastTense: string
  /** How activities tick off sessions, to show under them. */
  matchingText: string
  /**
   * Whether the finish predictions and the fitness projection (predictionMethods.ts,
   * fitnessProjection.ts) work for this sport. Without them schemes follow the distance and
   * paces come from the target or the profile's own way.
   */
  predicts: boolean
  /** Said in place of a projected finish, when `volumeWord` does not name the races. */
  noPredictionText?: string
  /** Whether a week takes paces from best efforts: when the goal has no target (true), or always. */
  usesEfforts: boolean | 'always'

  /** Weekly volume suggested without any in the weeks before. */
  minWeekVolume: number
  /** Sessions per week, whatever the history says. */
  minSessions: number
  maxSessions: number
  /** An easy session takes at most this much: more volume needs more sessions. */
  maxSessionVolume: number

  /** Weekly rise in base and build weeks without a scheme. */
  baseRamp: number
  buildRamp: number
  /** Every this many weeks a base or build week is lighter, to absorb the training. */
  lightWeekEvery: number
  lightWeekFactor: number
  /** Taper volume by weeks before race week: race week, the week before, two weeks before. */
  taperFactors: number[]

  limits: SafetyLimits
  presets: Record<SchemeKey, SchemePreset>
  /** The weekly rises the scheme search tries. */
  searchRamps: number[]
  /** The search tries peaks in steps of this much volume a week. */
  searchStep: number
  /** A scheme's peak is rounded to this. */
  peakStep: number
  /** No scheme peaks above this. */
  maxPeakVolume: number
  /** Weekly peak of the Balanced build-up for a race over a distance, taking about `raceSeconds`. */
  balancedPeak(raceMeters: number, raceSeconds: number): number
  /** The usual and the shortest sensible build-up for a race distance, in weeks. */
  usualCampaignWeeks(raceMeters: number, raceSeconds: number): { usual: number; least: number }
  /** The long session of a week with this volume. */
  longSessionVolume(weekVolume: number, phase: PhaseName, raceMeters: number, raceSeconds: number): number

  /**
   * The sessions of a week, and notes on them; `paceSource` when the paces come from elsewhere
   * than the race time, `paceText` to say so in the profile's own words.
   */
  buildWeek(ctx: WeekContext): { sessions: PlannedSession[]; notes: string[]; paceSource?: PaceSource; paceText?: string }
  /** Whether an activity does a session: far enough, and fast enough for a hard one. */
  fits(session: Pick<SuggestedSession, 'minVolume' | 'maxPace' | 'sport'>, activity: FitActivity): boolean
  /** Whether an activity without a set intensity still shows it was this hard session; never when left out. */
  shows?(session: Pick<SuggestedSession, 'volume' | 'minVolume' | 'minHardSeconds' | 'sport'>, activity: FitActivity): boolean

  // For a profile of several sports:
  /** The sport an activity's volume counts for, to split a week by; null for none. */
  sportOf?(sport: string): SessionSport | null
  /** What makes activities one session when counting how many a week has (null: not one); else a day is. */
  sessionKey?(activity: Pick<TrainingActivity, 'id' | 'parent_id' | 'moving_seconds'>): string | null
  /** The sessions done by several of the week's activities together: a brick, the race. */
  joinSessions?(sessions: PlannedSession[], week: TrainingActivity[], all: TrainingActivity[]): JointSession[]
}

export type FitActivity = Pick<TrainingActivity, 'distance_meters' | 'avg_speed_ms' | 'moving_seconds' | 'grade_adjusted_speed'> &
  Partial<Pick<TrainingActivity, 'zone_seconds' | 'zones_estimated' | 'sport'>>
