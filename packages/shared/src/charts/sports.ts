// Plotly figures for the Sports page, shared by the web and mobile apps. Each builder takes
// prepared data from ../sports.ts.

import type { Data, Layout } from 'plotly.js-dist-min'
import { activityUrl, weekUrl, withLinks } from './chartLinks'
import { formatDate, formatDuration, sportColor, sportLabel } from '../format/format'
import { formatClock, paceAxis } from '../format/speed'
import { DISCIPLINE_COLORS, dayKey } from '../training/training'
import type { Week } from '../training/training'
import { LEG_DISCIPLINES } from '../format/sports'
import type { LegDiscipline, LegHeartRate, LegPoint, Volume } from '../format/sports'
import type { TrainingActivity } from '../core/types'
import { noDataLayout } from './theme'
import type { Chart } from './theme'

const LEGEND_BELOW: Partial<Layout['legend']> = { orientation: 'h', y: -0.18, x: 0 }
const NEUTRAL = '#6b7280'

interface VolumeOptions {
  title: string
  color: string
  /** Distance unit: kilometres for runs and rides, metres for swims. */
  unit: 'km' | 'm'
  /** Name of the longest session in the legend, e.g. "Longest run". */
  longestLabel: string
}

/** Weekly distance as bars, with the longest session of each week as a line. */
export function volumeChart(weeks: Week<Volume>[], options: VolumeOptions): Chart {
  if (!weeks.some((w) => w.value.distance > 0)) return [[], noDataLayout(options.title)]
  const x = weeks.map((w) => dayKey(w.start))
  const scale = options.unit === 'km' ? 1 / 1000 : 1
  const format = options.unit === 'km' ? '.1f' : ',.0f'
  const links = weeks.map((w) => (w.value.count ? weekUrl(w.start) : null))
  return [
    [
      withLinks({
        type: 'bar',
        x,
        y: weeks.map((w) => w.value.distance * scale),
        name: `Distance (${options.unit})`,
        marker: { color: options.color },
        opacity: 0.85,
        customdata: weeks.map((w) => [
          `${w.value.count} ${w.value.count === 1 ? 'session' : 'sessions'}`,
          formatDuration(w.value.seconds),
          Math.round(w.value.elevation),
        ]) as never,
        hovertemplate:
          `%{y:${format}} ${options.unit} · %{customdata[0]}<br>` +
          '%{customdata[1]} · %{customdata[2]} m climbing<extra></extra>',
      } as Data, links),
      {
        type: 'scatter',
        mode: 'lines+markers',
        x,
        // Weeks without a session leave a gap instead of dropping to zero
        y: weeks.map((w) => (w.value.count ? w.value.longest * scale : null)),
        name: options.longestLabel,
        connectgaps: false,
        line: { color: NEUTRAL, width: 1.5, dash: 'dot' },
        marker: { color: NEUTRAL, size: 4 },
        hovertemplate: `${options.longestLabel}: %{y:${format}} ${options.unit}<extra></extra>`,
      },
    ],
    {
      title: { text: options.title },
      hovermode: 'x unified',
      xaxis: { type: 'date', tickformat: '%d %b', hoverformat: 'Week of %d-%m-%Y' },
      yaxis: { title: { text: `Distance (${options.unit})` }, rangemode: 'tozero' },
      legend: LEGEND_BELOW,
      margin: { l: 55, r: 20, t: 50, b: 40 },
    },
  ]
}

/** Bar labels for events: their date (names are long), numbered when two share a day. */
function eventLabels(events: TrainingActivity[]): string[] {
  const seen = new Map<string, number>()
  return events.map((e) => {
    const date = formatDate(e.date)
    const count = (seen.get(date) ?? 0) + 1
    seen.set(date, count)
    return count > 1 ? `${date} (${count})` : date
  })
}

const LEG_TREND: Record<LegDiscipline, { title: string; yTitle: string; unit: string; pace: boolean }> = {
  Swim: { title: 'Swim leg pace', yTitle: 'Pace (min/100 m)', unit: '/100 m', pace: true },
  Bike: { title: 'Bike leg speed', yTitle: 'Speed (km/h)', unit: 'km/h', pace: false },
  Run: { title: 'Run leg pace', yTitle: 'Pace (min/km)', unit: '/km', pace: true },
}

/** The pace or speed of one discipline's legs per event over time, one colour per event type. */
export function legTrendChart(points: LegPoint[], legDiscipline: LegDiscipline): Chart {
  const config = LEG_TREND[legDiscipline]
  if (!points.length) return [[], noDataLayout(config.title)]
  const sports = [...new Set(points.map((p) => p.event.sport))]
  const text = (v: number) => (config.pace ? `${formatClock(v)} ${config.unit}` : `${v.toFixed(1)} ${config.unit}`)
  const axis = config.pace ? paceAxis(points.map((p) => p.value)) : null
  return [
    sports.map((sport): Data => {
      const list = points.filter((p) => p.event.sport === sport)
      return withLinks({
        type: 'scatter',
        // Markers only: events differ in distance and a duathlon has two run legs on one day
        mode: 'markers',
        x: list.map((p) => p.leg.date),
        y: list.map((p) => p.value),
        name: sportLabel(sport),
        marker: { color: sportColor(sport), size: 9 },
        customdata: list.map((p) => [
          p.event.name,
          formatDate(p.event.date),
          text(p.value),
          p.leg.distance_meters ? `${(p.leg.distance_meters / 1000).toFixed(p.leg.distance_meters < 10_000 ? 2 : 1)} km` : '',
        ]) as never,
        hovertemplate: '<b>%{customdata[0]}</b><br>%{customdata[1]}<br>%{customdata[2]} · %{customdata[3]}<extra></extra>',
      } as Data, list.map((p) => activityUrl(p.event.id)))
    }),
    {
      title: { text: config.title },
      xaxis: { type: 'date', tickformat: '%b %Y' },
      yaxis: config.pace
        ? {
            title: { text: config.yTitle },
            ...(axis ? { range: axis.range, tickvals: axis.tickvals, ticktext: axis.ticktext } : { autorange: 'reversed' }),
          }
        : { title: { text: config.yTitle } },
      legend: LEGEND_BELOW,
      margin: { l: 60, r: 20, t: 50, b: 40 },
      hovermode: 'closest',
    },
  ]
}

/** Average heart rate of the swim, bike and run of each event, as grouped bars. */
export function legHeartRateChart(rows: LegHeartRate[]): Chart {
  const title = 'Heart rate per leg'
  if (!rows.length) return [[], noDataLayout(title)]
  const x = eventLabels(rows.map((r) => r.event))
  const links = rows.map((r) => activityUrl(r.event.id))
  const shown = LEG_DISCIPLINES.filter((d) => rows.some((r) => r.heartRate[d] !== undefined))
  const values = rows.flatMap((r) => shown.flatMap((d) => r.heartRate[d] ?? []))
  return [
    shown.map((d): Data => withLinks({
      type: 'bar',
      x,
      y: rows.map((r) => r.heartRate[d] ?? null),
      name: d,
      marker: { color: DISCIPLINE_COLORS[d] },
      customdata: rows.map((r) => [r.event.name]) as never,
      hovertemplate: `${d}: %{y:.0f} bpm<extra>%{customdata[0]}</extra>`,
    } as Data, links)),
    {
      title: { text: title },
      barmode: 'group',
      hovermode: 'x unified',
      xaxis: { type: 'category' },
      // Starting near the lowest value makes the differences between legs readable
      yaxis: { title: { text: 'Average heart rate (bpm)' }, range: [Math.max(0, Math.floor(Math.min(...values) / 10) * 10 - 10), Math.max(...values) + 5] },
      legend: LEGEND_BELOW,
      margin: { l: 55, r: 20, t: 50, b: 60 },
    },
  ]
}

/** Multisport events per year, stacked by sport (triathlon, duathlon, ...). */
export function eventsPerYearChart(perYear: { years: number[]; counts: Record<string, number[]> }): Chart {
  const title = 'Events per year'
  if (!perYear.years.length) return [[], noDataLayout(title)]
  const x = perYear.years.map(String)
  return [
    Object.entries(perYear.counts).map(
      ([sport, counts]): Data => ({
        type: 'bar',
        x,
        y: counts,
        name: sportLabel(sport),
        marker: { color: sportColor(sport) },
        hovertemplate: `${sportLabel(sport)}: %{y}<extra></extra>`,
      }),
    ),
    {
      title: { text: title },
      barmode: 'stack',
      hovermode: 'x unified',
      xaxis: { type: 'category' },
      yaxis: { title: { text: 'Events' }, dtick: 1, rangemode: 'tozero' },
      legend: LEGEND_BELOW,
      margin: { l: 50, r: 20, t: 50, b: 40 },
    },
  ]
}
