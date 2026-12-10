// The Training page's calculations, shared by the web and mobile apps: both render the same
// view, charts and captions; only the cards and controls around them differ. The per-sport
// trends (running, cycling, swimming, multisport) are on the Sports page: ./sportsPage.ts.
import {
  RAMP_WARNING_PCT,
  activeDays,
  activitiesByDay,
  addDays,
  calendarGrid,
  currentStreak,
  dailyLoads,
  dayKey,
  fitnessSeries,
  inRange,
  intensitySplit,
  longDecoupling,
  longestStreak,
  rangeStart,
  startOfDay,
  weeklyDisciplines,
  weeklyLoad,
  weeklyStreak,
  weeklyZones,
} from './training'
import type { Range } from './training'
import type { TrainingActivity, TrainingOverview } from '../core/types'
import {
  balanceChart,
  balanceDonut,
  calendarChart,
  decouplingChart,
  fitnessChart,
  weeklyLoadChart,
} from '../charts/training'

export type ZoneMode = 'hours' | 'pct'
export interface AnalyseProgress {
  done: number
  total: number
  name: string
}

export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(Math.round(n))}`

/** "Zones and load use max HR 192 bpm (watch) and threshold 175 bpm (watch)". */
export function thresholdText(t: TrainingOverview['thresholds']): string | null {
  const hr = (label: string, value: number | null, source: string | null) =>
    value ? `${label} ${Math.round(value)} bpm${source ? ` (${source})` : ''}` : null
  const parts = [hr('max HR', t.max_hr, t.max_hr_source), hr('threshold', t.threshold_hr, t.threshold_hr_source)].filter(
    (p): p is string => p !== null,
  )
  if (!parts.length && !t.ftp_cycling) return null
  let text = parts.length ? `Zones and load use ${parts.join(' and ')}` : 'Load uses heart rate'
  // Only rides use power for their load (runs use heart rate, even with running power)
  if (t.ftp_cycling) text += `; rides with power use your cycling FTP of ${Math.round(t.ftp_cycling)} W`
  return `${text}.`
}

/** Everything the Training page shows for a range, computed once per load or range change. */
export function trainingView(overview: TrainingOverview, range: Range, today = new Date()) {
  const all: TrainingActivity[] = overview.activities
  const from = rangeStart(range, today)

  // ── Fitness and form ──
  const fitness = fitnessSeries(all, today)
  const now = fitness[fitness.length - 1] ?? null
  const fitnessShown = from ? fitness.filter((d) => d.date >= from) : fitness

  // ── Weekly load, intensity and balance ──
  const zoneWeeks = weeklyZones(all, from, today)
  const balanceWeeks = weeklyDisciplines(all, from, today)

  // ── Consistency: the calendar spans at least the last 52 weeks ──
  const days = activeDays(all)
  const byDay = activitiesByDay(all)
  const yearAgo = addDays(startOfDay(today), -7 * 52 + 1)
  const calendarFrom = from && from > yearAgo ? from : yearAgo
  // Day keys sort like dates
  const fromKey = from ? dayKey(from) : ''
  const activeInRange = [...days].filter((key) => key >= fromKey).length

  return {
    now,
    fitness: fitnessChart(fitnessShown, byDay),
    weeklyLoad: weeklyLoadChart(weeklyLoad(all, from, today)),
    zoneWeeks,
    split: intensitySplit(zoneWeeks),
    balance: balanceChart(balanceWeeks),
    donut: balanceDonut(balanceWeeks),
    calendar: calendarChart(calendarGrid(dailyLoads(all), days, calendarFrom, today), byDay),
    streaks: {
      current: currentStreak(days, today),
      longest: longestStreak(days),
      weekly: weeklyStreak(days, today),
      active: activeInRange,
    },
    decoupling: decouplingChart(longDecoupling(all).filter((a) => inRange(a.date, from))),
  }
}

export type TrainingView = ReturnType<typeof trainingView>

/** Explanations under the Training charts. */
export const TRAINING_CAPTIONS = {
  fitness:
    'Fitness is the 42-day and fatigue the 7-day weighted average of your daily load (one hour at threshold = 100). ' +
    'Form is yesterday\'s fitness minus fatigue: green above +5 is fresh, blue −10 to −30 is productive training, ' +
    'red below −30 is overreaching.',
  weeklyLoad: `Bars turn amber when the 4-week average load rises more than ${RAMP_WARNING_PCT}% in a week (dashed line): building that fast raises the risk of injury and illness.`,
  balance: 'Moving time per week. Multisport events count per leg; running includes trail running.',
  calendar: 'Each square is a day, darker for a higher training load.',
  decoupling:
    'How much output per heartbeat (pace or power) drops from the first to the second half of sessions of an hour or more. ' +
    'Below 5% (dashed line) means your aerobic base held up well.',
}

/** The 80/20 caption under the intensity chart, or null without zone time. */
export function intensityCaption(split: TrainingView['split']): string | null {
  if (!(split.totalSeconds > 0)) return null
  return (
    `Easy (Z1–Z2) ${Math.round(split.easy)}% · moderate (Z3) ${Math.round(split.moderate)}% · hard (Z4–Z5) ${Math.round(split.hard)}%. ` +
    'The 80/20 guideline is about 80% easy and 20% moderate or hard' +
    (split.easy >= 75 ? ' — you are close to it.' : ' — more easy time would match it better.')
  )
}
