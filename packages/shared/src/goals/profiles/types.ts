// What the campaign suggestions (weekly sessions, schemes, campaign lengths) need to know about a
// sport. The suggestions themselves are the same for every sport; a profile holds the numbers
// and the sessions that differ. A campaign follows the profile of its main goal's sport.

import type { PhaseName } from '../campaignTools'
import type { BestEffortRow, CampaignScheme, Goal, TrainingActivity } from '../../core/types'
import type { PlannedSession, SuggestedSession } from './sessions'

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
  /** The week's planned volume in metres. */
  target: number
  /** Sessions this week. */
  sessions: number
  scheme: CampaignScheme | null
  /** Form says overreaching: hard sessions become recovery. */
  overreaching: boolean
  tsb: number | null
  /** Race time to take the paces from (the target, else the prediction), or null. */
  raceSeconds: number | null
  /** Best efforts, for profiles that take paces from them; may be empty. */
  efforts: BestEffortRow[]
  today: Date
}

/** Where a week's paces come from. */
export type PaceSource = 'target' | 'prediction' | 'threshold' | null

export interface SportProfile {
  key: string
  /** The activity sports whose distance counts as this sport's volume. */
  sports: ReadonlySet<string>
  /** The volume in words: "running" in "Little running in the last 4 weeks". */
  volumeWord: string
  /** "run" in "more than you have ever run". */
  pastParticiple: string
  /** "11.5 km" */
  volumeText(meters: number): string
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

  /** Weekly volume suggested without any in the weeks before. */
  minWeekMeters: number
  /** Sessions per week, whatever the history says. */
  minSessions: number
  maxSessions: number
  /** An easy session takes at most this much: more volume needs more sessions. */
  maxSessionMeters: number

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
  /** The search tries peaks in steps of this many metres a week. */
  searchStep: number
  /** No scheme peaks above this. */
  maxPeakMeters: number
  /** Weekly peak of the Balanced build-up for a race distance. */
  balancedPeak(raceMeters: number): number
  /** The usual and the shortest sensible build-up for a race distance, in weeks. */
  usualCampaignWeeks(raceMeters: number): { usual: number; least: number }
  /** The long session of a week with this volume. */
  longSessionMeters(weekMeters: number, phase: PhaseName, raceMeters: number): number

  /** The sessions of a week, and notes on them; `paceSource` when the paces come from elsewhere than the race time. */
  buildWeek(ctx: WeekContext): { sessions: PlannedSession[]; notes: string[]; paceSource?: PaceSource }
  /** Whether an activity does a session: far enough, and fast enough for a hard one. */
  fits(session: Pick<SuggestedSession, 'minMeters' | 'maxPace'>, activity: FitActivity): boolean
}

export type FitActivity = Pick<TrainingActivity, 'distance_meters' | 'avg_speed_ms' | 'moving_seconds' | 'grade_adjusted_speed'>
