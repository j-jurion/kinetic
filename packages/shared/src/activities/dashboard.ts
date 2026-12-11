// The numbers on the dashboard (home page), shared by the web and mobile apps.
import { totals } from './activityList'
import type { Totals } from './activityList'
import { parseDate } from '../format/format'
import { weekStart } from '../charts/graphs'
import type { ActivityRow, BestEffortRow } from '../core/types'

export interface Period {
  current: Totals
  /** The period before it, for comparison. */
  previous: Totals
}

export interface DashboardSummary {
  /** This week (Monday to now) and all of last week. */
  week: Period
  /** This year so far, and last year up to the same day. */
  year: Period
  recent: ActivityRow[]
}

function between(activities: ActivityRow[], from: Date, to: Date): Totals {
  return totals(
    activities.filter((a) => {
      const date = parseDate(a.date)
      return date !== null && date >= from && date < to
    }),
  )
}

/**
 * The first day the dashboard looks at (1 January of last year, for the year-on-year
 * comparison), as yyyy-mm-dd: it only needs the activities since then (`/activities?since=`).
 */
export function dashboardSince(today = new Date()): string {
  return `${today.getFullYear() - 1}-01-01`
}

/** Weekly and year-to-date totals, and the latest activities. Expects top-level activities, newest first. */
export function dashboardSummary(activities: ActivityRow[], today = new Date(), recentCount = 5): DashboardSummary {
  const monday = weekStart(today)
  const lastMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7)
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
  const year = today.getFullYear()
  const sameDayLastYear = new Date(year - 1, today.getMonth(), today.getDate() + 1)
  return {
    week: {
      current: between(activities, monday, tomorrow),
      previous: between(activities, lastMonday, monday),
    },
    year: {
      current: between(activities, new Date(year, 0, 1), tomorrow),
      previous: between(activities, new Date(year - 1, 0, 1), sameDayLastYear),
    },
    recent: activities.slice(0, recentCount),
  }
}

/** Percentage change from `previous` to `current`, or null when there is nothing to compare to. */
export function change(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return ((current - previous) / previous) * 100
}

/**
 * The personal records (the fastest effort per sport and distance) that were set most recently.
 * Running and trail running share their records, like on the best efforts page.
 */
export function latestRecords(efforts: BestEffortRow[], count = 4): BestEffortRow[] {
  const best = new Map<string, BestEffortRow>()
  for (const effort of efforts) {
    const family = effort.sport === 'trail_running' ? 'running' : effort.sport
    const key = `${family}:${effort.distance_meters}`
    const current = best.get(key)
    if (!current || effort.duration_seconds < current.duration_seconds) best.set(key, effort)
  }
  return [...best.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, count)
}

/** "Good morning" and friends, by the hour of the day. */
export function greeting(today = new Date()): string {
  const hour = today.getHours()
  if (hour < 5) return 'Good night'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

export interface CalendarDay {
  date: Date
  /** False for the days of the previous and next month that fill the first and last week. */
  inMonth: boolean
  isToday: boolean
  /** Its activities, earliest first. */
  activities: ActivityRow[]
}

export interface MonthCalendar {
  /** The first day of the month. */
  month: Date
  /** Monday to Sunday rows, covering the whole month. */
  weeks: CalendarDay[][]
  /** How many activities, active days and metres in the month itself. */
  count: number
  activeDays: number
  meters: number
  /** The sports done this month, most frequent first. */
  sports: string[]
}

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** The month of `month` (any day in it) as Monday-first weeks, with each day's activities. */
export function monthCalendar(activities: ActivityRow[], month: Date, today = new Date()): MonthCalendar {
  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const next = new Date(month.getFullYear(), month.getMonth() + 1, 1)
  const byDay = new Map<string, ActivityRow[]>()
  for (const activity of activities) {
    const date = parseDate(activity.date)
    if (!date) continue
    const key = dayKey(date)
    const list = byDay.get(key)
    if (list) list.push(activity)
    else byDay.set(key, [activity])
  }
  for (const list of byDay.values()) list.sort((a, b) => a.date.localeCompare(b.date))

  const weeks: CalendarDay[][] = []
  const sportCount = new Map<string, number>()
  let count = 0
  let activeDays = 0
  let meters = 0
  const todayKey = dayKey(today)
  for (let day = weekStart(first); day < next; ) {
    const week: CalendarDay[] = []
    for (let i = 0; i < 7; i++) {
      const dayActivities = byDay.get(dayKey(day)) ?? []
      const inMonth = day.getMonth() === first.getMonth()
      if (inMonth && dayActivities.length) {
        activeDays += 1
        for (const a of dayActivities) {
          count += 1
          meters += a.distance_meters ?? 0
          sportCount.set(a.sport, (sportCount.get(a.sport) ?? 0) + 1)
        }
      }
      week.push({ date: day, inMonth, isToday: dayKey(day) === todayKey, activities: dayActivities })
      day = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    }
    weeks.push(week)
  }
  const sports = [...sportCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([s]) => s)
  return { month: first, weeks, count, activeDays, meters, sports }
}
