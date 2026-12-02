// Plotly figures for the Sports page, shared by the web and mobile apps. Each builder takes
// prepared data from ../sports.ts.

import type { Data, Layout } from 'plotly.js-dist-min'
import { activityUrl, weekUrl, withLinks } from '../chartLinks'
import { formatDate, formatDuration, sportColor, sportLabel } from '../format'
import { formatClock } from '../speed'
import { DISCIPLINE_COLORS, dayKey } from '../training'
import type { Discipline, Week } from '../training'
import type { MultisportEvent, Volume } from '../sports'
import { noDataLayout } from './theme'
import type { Chart } from './theme'

const LEGEND_BELOW: Partial<Layout['legend']> = { orientation: 'h', y: -0.18, x: 0 }
const NEUTRAL = '#6b7280'
const TRANSITION_COLOR = '#facc15'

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

const SEGMENTS: (Discipline | 'Transitions')[] = ['Swim', 'Bike', 'Run', 'Other', 'Transitions']

/** Time per discipline (and in transition) for each multisport event, as stacked bars. */
export function eventSplitsChart(events: MultisportEvent[]): Chart {
  const title = 'Event splits'
  if (!events.length) return [[], noDataLayout(title)]
  // Bars are labelled by date (names are long); two events on one day get a number
  const seen = new Map<string, number>()
  const x = events.map((e) => {
    const date = formatDate(e.event.date)
    const count = (seen.get(date) ?? 0) + 1
    seen.set(date, count)
    return count > 1 ? `${date} (${count})` : date
  })
  const links = events.map((e) => activityUrl(e.event.id))
  const seconds = (e: MultisportEvent, segment: (typeof SEGMENTS)[number]) =>
    segment === 'Transitions' ? e.transitionSeconds : e.byDiscipline[segment]
  const segments = SEGMENTS.filter((segment) => events.some((e) => seconds(e, segment) > 0))
  return [
    segments.map(
      (segment, i): Data => withLinks({
        type: 'bar',
        x,
        y: events.map((e) => seconds(e, segment) / 60),
        name: segment,
        marker: { color: segment === 'Transitions' ? TRANSITION_COLOR : DISCIPLINE_COLORS[segment] },
        customdata: events.map((e) => [
          formatClock(seconds(e, segment)),
          e.totalSeconds ? Math.round((seconds(e, segment) / e.totalSeconds) * 100) : 0,
          e.event.name,
          formatClock(e.totalSeconds),
        ]) as never,
        // The first segment names the event and its total time once
        hovertemplate:
          (i === 0 ? '<b>%{customdata[2]}</b> · %{customdata[3]}<br>' : '') +
          `${segment}: %{customdata[0]} (%{customdata[1]}%)<extra></extra>`,
      } as Data, links),
    ),
    {
      title: { text: title },
      barmode: 'stack',
      hovermode: 'x unified',
      xaxis: { type: 'category' },
      yaxis: { title: { text: 'Minutes' } },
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
