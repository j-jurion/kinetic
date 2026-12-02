// Calculations behind the Sports page: per-discipline volume and trends for running, cycling and
// swimming, and the multisport events (triathlon, duathlon, ...) with their legs. Pure functions
// so they are easy to test.

import { parseDate, stepsPerMinute } from './format'
import { discipline, groupByWeek, isMultisportParent, paceOf, speedOf } from './training'
import type { Discipline, RunValue, Week } from './training'
import type { TrainingActivity } from './types'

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
