// The sessions a suggested week is made of, whatever the sport: their kinds, which of them are
// hard, and how much of one an activity must cover to tick it off.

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

/** Share of a session's planned distance an activity must cover to tick it off. */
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
  /** What to do: "8 km at 5:20–5:50 /km". */
  detail: string
  /** The least distance an activity needs to tick it off (MATCH_SHARE of `meters`). */
  minMeters: number
  /** For a hard session with paces, the slowest average pace that ticks it off (per the sport's pace distance). */
  maxPace: number | null
  /** The activity this week that did it, or null while still to do. */
  done: SessionDone | null
}

/** A session as a sport profile plans it, before this week's activities tick it off. */
export type PlannedSession = Omit<SuggestedSession, 'done'>
