// Plotly figures for the campaign page, shared by the web and mobile apps.

import type { Data, Layout, Shape } from 'plotly.js-dist-min'
import { weekUrl, withLinks } from '../chartLinks'
import { formatDate, parseDate } from '../format'
import type { CampaignWeek } from '../goals'
import type { Campaign, Goal } from '../types'
import { DISCIPLINES, DISCIPLINE_COLORS, addDays, dayKey } from '../training'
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
  const [traces, layout] = chart
  const range = dayRange(traces)
  if (!range) return chart
  const [first, last] = range
  // Labels are placed on the paper: Plotly widens a date axis to fit labels placed on it
  const span = Date.parse(last) - Date.parse(first)
  const paperX = (day: string) => (span > 0 ? (Date.parse(day) - Date.parse(first)) / span : 0)
  const shapes: Partial<Shape>[] = []
  const annotations: NonNullable<Layout['annotations']> = []
  for (const campaign of campaigns) {
    const end = parseDate(campaign.end_date)
    if (!end) continue
    const x0 = campaign.start_date > first ? campaign.start_date : first
    const after = dayKey(addDays(end, 1))
    const x1 = after < last ? after : last
    if (x0 >= x1) continue
    shapes.push({
      type: 'rect', xref: 'x', yref: 'paper', x0, x1, y0: 0, y1: 1,
      fillcolor: BAND_COLOR, opacity: 0.07, line: { width: 0 }, layer: 'below',
    })
    if (!labels) continue
    // Near the right edge a label ends where its band does, so it is not cut off
    const atEnd = paperX(x0) > 0.8
    annotations.push({
      xref: 'paper', yref: 'paper', x: paperX(atEnd ? x1 : x0), y: 1, xanchor: atEnd ? 'right' : 'left',
      yanchor: 'top', showarrow: false, text: campaign.name, font: { size: 10, color: BAND_COLOR },
      xshift: atEnd ? -4 : 4, yshift: -2,
    })
  }
  for (const goal of goals) {
    if (goal.kind !== 'race' || !goal.date || goal.date < first || goal.date > last) continue
    shapes.push({
      type: 'line', xref: 'x', yref: 'paper', x0: goal.date, x1: goal.date, y0: 0, y1: 1,
      line: { color: BAND_COLOR, width: 1.5, dash: 'dot' }, layer: 'below',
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
