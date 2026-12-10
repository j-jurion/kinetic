// Plotly figures for the campaign page, shared by the web and mobile apps.

import type { Data, Layout, Shape } from 'plotly.js-dist-min'
import { weekUrl, withLinks } from './chartLinks'
import { distanceLabel, formatDate, formatDuration, parseDate } from '../format/format'
import type { CampaignWeek } from '../goals/goals'
import { PHASE_COLORS, alignedWeeks } from '../goals/campaignTools'
import type { CampaignPhase, PredictionPoint } from '../goals/campaignTools'
import type { Campaign, Goal } from '../core/types'
import { DISCIPLINES, DISCIPLINE_COLORS, addDays, dayKey } from '../training/training'
import { noDataLayout } from './theme'
import type { Chart } from './theme'

/** Hours per week of the campaign, stacked per discipline, with the week today is in marked. */
export function campaignVolumeChart(weeks: CampaignWeek[]): Chart {
  const title = 'Weekly volume'
  if (!weeks.length) return [[], noDataLayout(title)]
  const x = weeks.map((w) => dayKey(w.start))
  const labels = weeks.map((w) => `Week ${w.number} · ${formatDate(w.start)} – ${formatDate(addDays(w.start, 6))}`)
  const links = weeks.map((w) => (w.future ? null : weekUrl(w.start)))
  const traces: Data[] = DISCIPLINES.filter((d) => weeks.some((w) => w.disciplines[d] > 0)).map((d) =>
    withLinks(
      {
        type: 'bar',
        x,
        y: weeks.map((w) => w.disciplines[d] / 3600),
        name: d,
        marker: { color: DISCIPLINE_COLORS[d] },
        customdata: labels as never,
        hovertemplate: `%{customdata}<br>${d}: %{y:.1f} h<extra></extra>`,
      },
      links,
    ),
  )
  const current = weeks.find((w) => w.current)
  return [
    traces,
    {
      title: { text: title },
      barmode: 'stack',
      hovermode: 'closest',
      xaxis: { type: 'date', tickformat: '%d %b', hoverformat: '%d-%m-%Y' },
      yaxis: { title: { text: 'Hours' }, rangemode: 'tozero' },
      showlegend: traces.length > 1,
      legend: { orientation: 'h', y: -0.18, x: 0 },
      margin: { l: 55, r: 20, t: 50, b: 40 },
      shapes: current
        ? [
            {
              type: 'rect',
              xref: 'x',
              yref: 'paper',
              x0: dayKey(addDays(current.start, -3)),
              x1: dayKey(addDays(current.start, 3)),
              y0: 0,
              y1: 1,
              fillcolor: '#f97316',
              opacity: 0.08,
              line: { width: 0 },
              layer: 'below',
            },
          ]
        : [],
    },
  ]
}

const BAND_COLOR = '#8b5cf6'

/** The first and last day a chart's traces cover, as YYYY-MM-DD. */
function dayRange(traces: Data[]): [string, string] | null {
  const days = traces.flatMap((t) => (('x' in t && Array.isArray(t.x) ? t.x : []) as unknown[]).filter((x): x is string => typeof x === 'string'))
  if (!days.length) return null
  days.sort()
  return [days[0].slice(0, 10), days[days.length - 1].slice(0, 10)]
}

interface Band {
  label: string
  /** First day and the day after the last, YYYY-MM-DD. */
  start: string
  end: string
  color: string
}

/**
 * A date chart with bands drawn behind it (labelled unless ``labels`` is false) and dotted
 * lines on some days. Bands are clipped to the days the chart shows, so they never widen it.
 */
function withBands(chart: Chart, bands: Band[], lines: { day: string; color: string }[], labels: boolean, opacity: number): Chart {
  const [traces, layout] = chart
  const range = dayRange(traces)
  if (!range) return chart
  const [first, last] = range
  // Labels are placed on the paper: Plotly widens a date axis to fit labels placed on it
  const span = Date.parse(last) - Date.parse(first)
  const paperX = (day: string) => (span > 0 ? (Date.parse(day) - Date.parse(first)) / span : 0)
  const shapes: Partial<Shape>[] = []
  const annotations: NonNullable<Layout['annotations']> = []
  for (const band of bands) {
    const x0 = band.start > first ? band.start : first
    const x1 = band.end < last ? band.end : last
    if (x0 >= x1) continue
    shapes.push({
      type: 'rect', xref: 'x', yref: 'paper', x0, x1, y0: 0, y1: 1,
      fillcolor: band.color, opacity, line: { width: 0 }, layer: 'below',
    })
    if (!labels) continue
    // Near the right edge a label ends where its band does, so it is not cut off
    const atEnd = paperX(x0) > 0.8
    annotations.push({
      xref: 'paper', yref: 'paper', x: paperX(atEnd ? x1 : x0), y: 1, xanchor: atEnd ? 'right' : 'left',
      yanchor: 'top', showarrow: false, text: band.label, font: { size: 10, color: band.color },
      xshift: atEnd ? -4 : 4, yshift: -2,
    })
  }
  for (const line of lines) {
    if (line.day < first || line.day > last) continue
    shapes.push({
      type: 'line', xref: 'x', yref: 'paper', x0: line.day, x1: line.day, y0: 0, y1: 1,
      line: { color: line.color, width: 1.5, dash: 'dot' }, layer: 'below',
    })
  }
  if (!shapes.length) return chart
  return [
    traces,
    {
      ...layout,
      shapes: [...(layout.shapes ?? []), ...shapes],
      annotations: [...(layout.annotations ?? []), ...annotations],
    },
  ]
}

/**
 * A date chart with the campaigns drawn behind it as bands (labelled unless ``labels`` is
 * false), and race goals as dotted lines. Bands are clipped to the days the chart shows, so
 * they never widen it.
 */
export function withCampaignBands(
  chart: Chart,
  campaigns: Pick<Campaign, 'name' | 'start_date' | 'end_date'>[],
  goals: Pick<Goal, 'kind' | 'date'>[] = [],
  { labels = true }: { labels?: boolean } = {},
): Chart {
  const bands = campaigns.flatMap((campaign): Band[] => {
    const end = parseDate(campaign.end_date)
    return end ? [{ label: campaign.name, start: campaign.start_date, end: dayKey(addDays(end, 1)), color: BAND_COLOR }] : []
  })
  const lines = goals.filter((g) => g.kind === 'race' && g.date).map((g) => ({ day: g.date!, color: BAND_COLOR }))
  return withBands(chart, bands, lines, labels, 0.07)
}

/** A date chart with a campaign's phases (base, build, peak, taper) as coloured bands. */
export function withPhaseBands(chart: Chart, phases: CampaignPhase[], { labels = true }: { labels?: boolean } = {}): Chart {
  const bands = phases.map((p): Band => ({ label: p.name, start: dayKey(p.start), end: dayKey(p.end), color: PHASE_COLORS[p.name] }))
  return withBands(chart, bands, [], labels, 0.08)
}

/** Where a predicted point comes from, for its hover text. */
const pointSource = (p: PredictionPoint) =>
  p.source
    ? `from ${p.source.activity_name}: ${distanceLabel(p.source.distance_meters, 'running')} in ${formatDuration(p.source.duration_seconds)}`
    : `from ${Math.round((p.weeklyMeters ?? 0) / 1000)} km a week`

/**
 * The predicted finish time over time against a reference (a dashed line): the target over a
 * campaign, or the record at the distance on the Best Efforts page.
 */
export function predictionChart(
  points: PredictionPoint[],
  target: number | null,
  { title = 'Predicted finish time', targetLabel = 'Target', dateFormat = '%d %b' }: { title?: string; targetLabel?: string; dateFormat?: string } = {},
): Chart {
  if (!points.length) return [[], noDataLayout(title)]
  const minutes = (s: number) => s / 60
  const sources = points.map((p) => `${formatDuration(Math.round(p.seconds))}<br>${pointSource(p)}`)
  const values = points.map((p) => minutes(p.seconds))
  const all = target ? [...values, minutes(target)] : values
  const pad = Math.max(2, (Math.max(...all) - Math.min(...all)) * 0.15)
  return [
    [
      {
        type: 'scatter',
        mode: 'lines+markers',
        x: points.map((p) => dayKey(p.day)),
        y: values,
        name: 'Predicted',
        line: { color: BAND_COLOR, width: 2.5 },
        marker: { size: 6 },
        customdata: sources as never,
        hovertemplate: '%{x|%d-%m-%Y}<br>Predicted %{customdata}<extra></extra>',
      },
    ],
    {
      title: { text: title },
      hovermode: 'closest',
      xaxis: { type: 'date', tickformat: dateFormat },
      yaxis: { title: { text: 'Minutes' }, range: [Math.min(...all) - pad, Math.max(...all) + pad] },
      showlegend: false,
      margin: { l: 55, r: 20, t: 50, b: 40 },
      shapes: target
        ? [{ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: minutes(target), y1: minutes(target), line: { color: '#22c55e', width: 1.5, dash: 'dash' } }]
        : [],
      annotations: target
        ? [{ xref: 'paper', x: 1, xanchor: 'right', yref: 'y', y: minutes(target), yanchor: 'bottom', showarrow: false, text: `${targetLabel} ${formatDuration(target)}`, font: { size: 10, color: '#22c55e' } }]
        : [],
    },
  ]
}

const COMPARE_COLORS = ['#f97316', '#8b5cf6', '#9ca3af']

/** Hours per week of campaigns lined up by weeks to race day. */
export function campaignCompareChart(series: { name: string; weeks: CampaignWeek[] }[]): Chart {
  const title = 'Weekly hours, by weeks to race day'
  if (!series.some((s) => s.weeks.length)) return [[], noDataLayout(title)]
  const traces: Data[] = series.map((s, i) => {
    const weeks = alignedWeeks(s.weeks).filter((w) => !w.week.future)
    return {
      type: 'scatter',
      mode: 'lines+markers',
      x: weeks.map((w) => w.offset),
      y: weeks.map((w) => w.week.seconds / 3600),
      name: s.name,
      line: { color: COMPARE_COLORS[i % COMPARE_COLORS.length], width: i ? 1.5 : 2.5, dash: i ? 'dot' : 'solid' },
      marker: { size: i ? 4 : 6 },
      customdata: weeks.map((w) => `Week ${w.week.number}`) as never,
      hovertemplate: `${s.name}<br>%{customdata}: %{y:.1f} h<extra></extra>`,
    }
  })
  return [
    traces,
    {
      title: { text: title },
      hovermode: 'x unified',
      xaxis: { title: { text: 'Weeks to race day' }, dtick: 2, zeroline: false },
      yaxis: { title: { text: 'Hours' }, rangemode: 'tozero' },
      legend: { orientation: 'h', y: -0.25, x: 0 },
      margin: { l: 55, r: 20, t: 50, b: 60 },
    },
  ]
}
