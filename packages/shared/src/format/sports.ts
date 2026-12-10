// Calculations behind the Sports page: per-discipline volume and trends for running, cycling and
// swimming, and the multisport events (triathlon, duathlon, ...) with their legs. Pure functions
// so they are easy to test.

import { parseDate, sportColor, stepsPerMinute } from './format'
import {
  discipline,
  disciplineActivities,
  groupByWeek,
  inRange,
  isMultisportParent,
  isRun,
  paceOf,
  speedOf,
} from '../training/training'
import type { Discipline, RunValue, Week } from '../training/training'
import type { TrainingActivity } from '../core/types'

export const isRide = (a: TrainingActivity) => a.sport === 'cycling'
export const isSwim = (a: TrainingActivity) => a.sport === 'swimming'

/** Elapsed seconds, falling back to moving time when the recorded duration is broken. */
export function elapsedSeconds(a: TrainingActivity): number {
  return a.duration_seconds > 0 && a.duration_seconds < 86_400 ? a.duration_seconds : a.moving_seconds
}

// ── Weekly volume ────────────────────────────────────────────────────────────

export interface Volume {
  /** Metres. */
  distance: number
  /** Moving seconds. */
  seconds: number
  elevation: number
  count: number
  /** Metres of the longest session that week. */
  longest: number
}

/**
 * Weekly distance, time, climbing and longest session of the activities that match, from
 * `from` (or their first one) to today. Pass multisport legs, not the events that hold them.
 */
export function weeklyVolume(
  activities: TrainingActivity[],
  match: (a: TrainingActivity) => boolean,
  from: Date | null,
  today = new Date(),
): Week<Volume>[] {
  const list = activities.filter(match)
  const first = from ?? list.map((a) => parseDate(a.date)).find((d): d is Date => d !== null) ?? null
  if (!first || !list.length) return []
  return groupByWeek(
    list,
    first,
    today,
    (): Volume => ({ distance: 0, seconds: 0, elevation: 0, count: 0, longest: 0 }),
    (week, a) => {
      const distance = a.distance_meters ?? 0
      week.distance += distance
      week.seconds += a.moving_seconds || 0
      week.elevation += a.elevation_gain_meters ?? 0
      week.count += 1
      week.longest = Math.max(week.longest, distance)
    },
  )
}

// ── Per-activity trends ──────────────────────────────────────────────────────

/** Pace per activity in seconds per `per` metres (1000 for runs, 100 for swims). */
export function paceValues(
  activities: TrainingActivity[],
  match: (a: TrainingActivity) => boolean,
  per: number,
  minSeconds = 300,
): RunValue[] {
  return activities.flatMap((a) => {
    const speed = speedOf(a)
    if (!match(a) || !speed || a.moving_seconds < minSeconds) return []
    return [{ activity: a, value: (paceOf(speed) * per) / 1000 }]
  })
}

export type RideMetric = 'speed' | 'power' | 'efficiency' | 'cadence'

/**
 * One value per ride for the metric: average speed (km/h), average power (W), efficiency factor
 * (normalized power, or average power, per heartbeat) or cadence (rpm). Rides under 10 minutes
 * are left out.
 */
export function rideValues(activities: TrainingActivity[], metric: RideMetric): RunValue[] {
  return activities.flatMap((a) => {
    if (!isRide(a) || a.moving_seconds < 600) return []
    let value: number | null = null
    if (metric === 'speed') {
      const speed = speedOf(a)
      value = speed ? speed * 3.6 : null
    } else if (metric === 'power') {
      value = a.avg_power || null
    } else if (metric === 'efficiency') {
      const power = a.normalized_power || a.avg_power
      value = power && a.avg_heart_rate ? power / a.avg_heart_rate : null
    } else {
      value = a.avg_cadence ? stepsPerMinute(a.avg_cadence, a.sport) : null
    }
    return value && value > 0 ? [{ activity: a, value }] : []
  })
}

export type SwimMetric = 'pace' | 'swolf' | 'stroke_rate'

/** One value per swim: pace (seconds per 100 m), SWOLF or stroke rate. */
export function swimValues(activities: TrainingActivity[], metric: SwimMetric): RunValue[] {
  if (metric === 'pace') return paceValues(activities, isSwim, 100, 120)
  const field = metric === 'swolf' ? 'avg_swolf' : 'avg_stroke_rate'
  return activities.filter((a) => isSwim(a) && (a[field] ?? 0) > 0).map((a) => ({ activity: a, value: a[field]! }))
}

// ── Multisport events ────────────────────────────────────────────────────────

export interface EventLeg {
  activity: TrainingActivity
  discipline: Discipline
  seconds: number
}

export interface MultisportEvent {
  event: TrainingActivity
  /** The legs in the order they started. */
  legs: EventLeg[]
  /** Elapsed seconds per discipline, summed over its legs. */
  byDiscipline: Record<Discipline, number>
  /** Time between the legs: the event's elapsed time minus that of its legs (never negative). */
  transitionSeconds: number
  totalSeconds: number
}

/** Triathlons, duathlons and other multisport events with their legs, oldest first. */
export function multisportEvents(activities: TrainingActivity[]): MultisportEvent[] {
  const legsByParent = new Map<number, TrainingActivity[]>()
  for (const a of activities) {
    if (a.parent_id === null) continue
    const list = legsByParent.get(a.parent_id) ?? []
    list.push(a)
    legsByParent.set(a.parent_id, list)
  }
  return activities
    .filter(isMultisportParent)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((event) => {
      const legs = [...(legsByParent.get(event.id) ?? [])]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((a) => ({ activity: a, discipline: discipline(a.sport), seconds: elapsedSeconds(a) }))
      const byDiscipline: Record<Discipline, number> = { Swim: 0, Bike: 0, Run: 0, Other: 0 }
      for (const leg of legs) byDiscipline[leg.discipline] += leg.seconds
      const legSeconds = legs.reduce((s, l) => s + l.seconds, 0)
      const total = Math.max(elapsedSeconds(event), legSeconds)
      return { event, legs, byDiscipline, transitionSeconds: total - legSeconds, totalSeconds: total }
    })
}

export type LegDiscipline = Exclude<Discipline, 'Other'>
export const LEG_DISCIPLINES: LegDiscipline[] = ['Swim', 'Bike', 'Run']

export interface LegPoint {
  event: TrainingActivity
  leg: TrainingActivity
  /** Seconds per 100 m for swims, km/h for rides, seconds per km for runs. */
  value: number
}

/** How each event's swim, bike or run legs went: pace (swims, runs) or speed (rides), oldest first. */
export function legPerformance(events: MultisportEvent[], legDiscipline: LegDiscipline): LegPoint[] {
  return events.flatMap((e) =>
    e.legs.flatMap((l) => {
      const speed = l.discipline === legDiscipline ? speedOf(l.activity) : null
      if (!speed) return []
      const value = legDiscipline === 'Bike' ? speed * 3.6 : (paceOf(speed) * (legDiscipline === 'Swim' ? 100 : 1000)) / 1000
      return [{ event: e.event, leg: l.activity, value }]
    }),
  )
}

/** The swim, bike and run disciplines with at least one leg that has a pace or speed. */
export const legDisciplines = (events: MultisportEvent[]): LegDiscipline[] =>
  LEG_DISCIPLINES.filter((d) => legPerformance(events, d).length > 0)

export interface LegHeartRate {
  event: TrainingActivity
  /** Average heart rate per discipline, weighted by leg time; missing without heart-rate data. */
  heartRate: Partial<Record<LegDiscipline, number>>
}

/** Average heart rate of each event's swim, bike and run, for the events with heart-rate data. */
export function legHeartRates(events: MultisportEvent[]): LegHeartRate[] {
  return events.flatMap((e) => {
    const heartRate: Partial<Record<LegDiscipline, number>> = {}
    for (const d of LEG_DISCIPLINES) {
      const legs = e.legs.filter((l) => l.discipline === d && (l.activity.avg_heart_rate ?? 0) > 0 && l.seconds > 0)
      const seconds = legs.reduce((s, l) => s + l.seconds, 0)
      if (seconds) heartRate[d] = legs.reduce((s, l) => s + l.activity.avg_heart_rate! * l.seconds, 0) / seconds
    }
    return Object.keys(heartRate).length ? [{ event: e.event, heartRate }] : []
  })
}

/** Number of multisport events per year and sport (triathlon, duathlon, multisport). */
export function eventsPerYear(events: MultisportEvent[]): { years: number[]; counts: Record<string, number[]> } {
  const years = [...new Set(events.flatMap((e) => parseDate(e.event.date)?.getFullYear() ?? []))].sort((a, b) => a - b)
  const counts: Record<string, number[]> = {}
  for (const e of events) {
    const year = parseDate(e.event.date)?.getFullYear()
    if (year === undefined) continue
    counts[e.event.sport] ??= years.map(() => 0)
    counts[e.event.sport][years.indexOf(year)] += 1
  }
  return { years, counts }
}

// ── The sport tabs of the Sports page ────────────────────────────────────────

/** The subpages of the Sports page, in tab order; the key is also the route: /sports/<key>. */
export type SportKey = 'multisport' | 'running' | 'cycling' | 'swimming'

export const SPORT_TABS: { key: SportKey; label: string; icon: string; color: string }[] = [
  { key: 'multisport', label: 'Multisport', icon: 'workspaces', color: sportColor('triathlon') },
  { key: 'running', label: 'Running', icon: 'directions_run', color: sportColor('running') },
  { key: 'cycling', label: 'Cycling', icon: 'directions_bike', color: sportColor('cycling') },
  { key: 'swimming', label: 'Swimming', icon: 'pool', color: sportColor('swimming') },
]

export const SPORT_KEYS = SPORT_TABS.map((t) => t.key)

export const isSportKey = (value: string | null | undefined): value is SportKey => SPORT_KEYS.some((key) => key === value)

const MATCH: Record<Exclude<SportKey, 'multisport'>, (a: TrainingActivity) => boolean> = {
  running: isRun,
  cycling: isRide,
  swimming: isSwim,
}

/**
 * The sports with something to show, in any range: multisport events, runs,
 * rides and swims (multisport legs included). All four when there are no activities at all.
 */
export function availableSports(activities: TrainingActivity[]): SportKey[] {
  const legs = disciplineActivities(activities)
  const shown = SPORT_KEYS.filter((key) =>
    key === 'multisport' ? activities.some(isMultisportParent) : legs.some(MATCH[key]),
  )
  return shown.length ? shown : SPORT_KEYS
}

export interface SportSummary {
  /** Events for multisport, sessions (multisport legs included) otherwise. */
  count: number
  /** Metres. */
  distance: number
  seconds: number
}

/** The numbers at the top of a sport's tab, from `from` (or all history). */
export function sportSummary(activities: TrainingActivity[], sport: SportKey, from: Date | null): SportSummary {
  if (sport === 'multisport') {
    const events = multisportEvents(activities).filter((e) => inRange(e.event.date, from))
    return {
      count: events.length,
      distance: events.reduce((s, e) => s + (e.event.distance_meters ?? 0), 0),
      seconds: events.reduce((s, e) => s + e.totalSeconds, 0),
    }
  }
  const list = disciplineActivities(activities).filter((a) => MATCH[sport](a) && inRange(a.date, from))
  return {
    count: list.length,
    distance: list.reduce((s, a) => s + (a.distance_meters ?? 0), 0),
    seconds: list.reduce((s, a) => s + (a.moving_seconds || 0), 0),
  }
}

/** A total time as "61h 58m" or "45m": seconds would only be noise. */
function totalTime(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  return h ? `${h}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`
}

/** The summary as [label, value] stat tiles. */
export function summaryStats(sport: SportKey, summary: SportSummary): [string, string][] {
  return [
    [sport === 'multisport' ? 'Events' : 'Sessions', String(summary.count)],
    ['Distance', `${(summary.distance / 1000).toFixed(sport === 'swimming' ? 1 : 0)} km`],
    [sport === 'multisport' ? 'Total time' : 'Moving time', totalTime(summary.seconds)],
  ]
}
