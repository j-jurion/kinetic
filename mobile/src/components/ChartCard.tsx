import type { Chart } from '@kinetic/shared/charts/training'
import { ChartView } from './PlotView'
import { Caption, Card } from './ui'

/** A chart card with optional controls above and a caption below. */
export function ChartCard({ chart, height = 320, caption, controls, children }: {
  chart?: Chart | null
  height?: number
  caption?: string | null
  controls?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <Card>
      {controls}
      {children}
      {chart && <ChartView chart={chart} height={height} />}
      {caption && <Caption>{caption}</Caption>}
    </Card>
  )
}
