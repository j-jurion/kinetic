// The sessions a suggested week is made of, whatever the sport: their kinds, which of them are
// hard, and how much of one an activity must cover to tick it off.

export type SessionType = 'easy' | 'long' | 'tempo' | 'intervals' | 'race_pace' | 'recovery' | 'shakeout' | 'race' | 'brick'

/** The sport of a session in a week of several sports. */
export type SessionSport = 'swimming' | 'cycling' | 'running'

export const SESSION_LABELS: Record<SessionType, string> = {
  easy: 'Easy run',
  long: 'Long run',
  tempo: 'Tempo run',
  intervals: 'Intervals',
  race_pace: 'Race pace',
  recovery: 'Recovery run',
  shakeout: 'Shakeout',
  race: 'Race',
  brick: 'Brick',
}

/** Hard sessions, which want an easy day between them. */
export const HARD_SESSIONS = new Set<SessionType>(['tempo', 'intervals', 'race_pace', 'brick'])

/** Share of a session's planned volume an activity must cover to tick it off. */
export const MATCH_SHARE: Record<SessionType, number> = {
  easy: 0.7,
  recovery: 0.7,
  shakeout: 0.7,
  long: 0.8,
  tempo: 0.8,
  intervals: 0.8,
  race_pace: 0.8,
  race: 0.9,
  brick: 0.7,
}

export interface SessionDone {
  id: number
  name: string
  date: string
  volume: number
}

export interface SuggestedSession {
  type: SessionType
  /** Its sport, in a week of several; left out in a week of one, and for a brick or a race. */
  sport?: SessionSport
  /** What a brick is made of, in order. */
  parts?: { sport: SessionSport; volume: number }[]
  title: string
  /** Planned volume (in the profile's unit), warm-up and cool-down included. */
  volume: number
  /** What to do: "8 km at 5:20–5:50 /km". */
  detail: string
  /** The least volume an activity needs to tick it off (MATCH_SHARE of `volume`). */
  minVolume: number
  /** For a hard session with paces, the slowest average pace that ticks it off (per the sport's pace distance). */
  maxPace: number | null
  /** For a hard session told by heart rate, the least time in zone 4 and up that shows it was done. */
  minHardSeconds?: number
  /** The activity this week that did it, or null while still to do. */
  done: SessionDone | null
}

/** A session as a sport profile plans it, before this week's activities tick it off. */
export type PlannedSession = Omit<SuggestedSession, 'done'>
