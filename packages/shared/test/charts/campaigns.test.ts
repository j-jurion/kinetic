// Chart tests: run by vitest but left out of the shared typecheck, as the chart modules need
// Plotly's types, which only the apps install (see tsconfig.json).
import { describe, expect, it } from 'vitest'
import { withCampaignBands } from '../../src/charts/campaigns'
import type { Chart } from '../../src/charts/theme'

describe('campaign bands', () => {
  const chart: Chart = [[{ type: 'scatter', x: ['2026-03-01', '2026-06-30'], y: [1, 2] }], { shapes: [{ type: 'line' }] }]
  it('draws campaigns clipped to the chart, with race goals as lines', () => {
    const [, layout] = withCampaignBands(
      chart,
      [
        { name: 'Spring', start_date: '2026-01-05', end_date: '2026-04-12' },
        { name: 'Autumn', start_date: '2026-08-01', end_date: '2026-09-27' },
      ],
      [{ kind: 'race', date: '2026-04-12' }, { kind: 'race', date: '2026-09-27' }],
    )
    expect(layout.shapes).toHaveLength(3)
    expect(layout.shapes![1]).toMatchObject({ type: 'rect', x0: '2026-03-01', x1: '2026-04-13' })
    expect(layout.shapes![2]).toMatchObject({ type: 'line', x0: '2026-04-12' })
    expect(layout.annotations!.map((a: { text?: string }) => a.text)).toEqual(['Spring'])
    // On the paper, so the label does not widen the axis
    expect(layout.annotations![0]).toMatchObject({ xref: 'paper', x: 0 })
  })
  it('leaves the labels out when asked', () => {
    const [, layout] = withCampaignBands(chart, [{ name: 'Spring', start_date: '2026-01-05', end_date: '2026-04-12' }], [], { labels: false })
    expect(layout.annotations).toEqual([])
  })
  it('leaves a chart without campaigns in range alone', () => {
    expect(withCampaignBands(chart, [{ name: 'Old', start_date: '2025-01-01', end_date: '2025-02-01' }])).toBe(chart)
  })
})
