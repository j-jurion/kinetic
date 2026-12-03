// Plotly figures for the campaign page, shared by the web and mobile apps.

import type { Data } from 'plotly.js-dist-min'
import { weekUrl, withLinks } from '../chartLinks'
import { formatDate } from '../format'
import type { CampaignWeek } from '../goals'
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
