// The Sports page: multisport events, running, cycling and swimming, discipline by discipline.
// The view, charts and captions are shared with mobile (packages/shared/src/sportsPage.ts).
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { formatDate } from '@kinetic/shared/format'
import { formatClock } from '@kinetic/shared/speed'
import type { Range } from '@kinetic/shared/training'
import { signed } from '@kinetic/shared/trainingPage'
import {
  DYNAMICS,
  RIDE_METRICS,
  SPORTS_CAPTIONS,
  SWIM_METRICS,
  dynamicsChart,
  eventRows,
  metricOptions,
  rideChart,
  sportsView,
  swimChart,
} from '@kinetic/shared/sportsPage'
import type { Dynamics, RideMetric, SportsView, SwimMetric } from '@kinetic/shared/sportsPage'
import type { TrainingOverview } from '@kinetic/shared/types'
import { useLatestRequest } from '../lib/useLatestRequest'
import { ChartCard, Toggle } from '../components/ChartCard'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { Plot } from '../components/Plot'
import type { Chart } from '@kinetic/shared/charts/training'
import { PageLoading } from '../components/PageLoading'

function ChartPlot({ chart, height = 340 }: { chart: Chart; height?: number }) {
  return <Plot data={chart[0]} layout={chart[1]} style={{ height }} />
}

// Times with a pace or speed read best on one line; the table scrolls sideways instead
const NOWRAP = { whiteSpace: 'nowrap' } as const

function EventTable({ events }: { events: SportsView['events'] }) {
  return (
    <table className="data-table w-full">
      <thead>
        <tr>
          <th>Date</th>
          <th>Event</th>
          <th>Type</th>
          <th className="text-right">Total</th>
          <th className="text-right">Swim</th>
          <th className="text-right">Bike</th>
          <th className="text-right">Run</th>
          <th className="text-right">Transitions</th>
        </tr>
      </thead>
      <tbody>
        {eventRows(events).map((row) => (
          <tr key={row.id}>
            <td style={NOWRAP}>{row.date}</td>
            <td>
              <Link to={`/activity/${row.id}`}>{row.name}</Link>
            </td>
            <td>{row.type}</td>
            <td className="text-right" style={NOWRAP}>{row.total}</td>
            <td className="text-right" style={NOWRAP}>{row.swim}</td>
            <td className="text-right" style={NOWRAP}>{row.bike}</td>
            <td className="text-right" style={NOWRAP}>{row.run}</td>
            <td className="text-right" style={NOWRAP}>{row.transitions}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function BrickTable({ bricks }: { bricks: SportsView['bricks'] }) {
  return (
    <table className="data-table w-full">
      <thead>
        <tr>
          <th>Date</th>
          <th>Run</th>
          <th className="text-right">Distance</th>
          <th className="text-right">Pace</th>
          <th className="text-right">Normal runs</th>
          <th className="text-right">Difference</th>
        </tr>
      </thead>
      <tbody>
        {[...bricks].reverse().map((b) => (
          <tr key={b.activity.id}>
            <td>{formatDate(b.activity.date)}</td>
            <td>
              <Link to={`/activity/${b.activity.parent_id ?? b.activity.id}`}>{b.activity.name}</Link>
            </td>
            <td className="text-right">{((b.activity.distance_meters ?? 0) / 1000).toFixed(1)} km</td>
            <td className="text-right">{formatClock(b.pace)} /km</td>
            <td className="text-right">
              {b.normalPace !== null ? `${formatClock(b.normalPace)} /km (${b.normalCount})` : '–'}
            </td>
            <td className="text-right">{b.normalPace !== null ? `${signed(b.pace - b.normalPace)} s/km` : '–'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** A short note in place of a chart card, e.g. when the range has no events. */
function EmptyCard({ title, text }: { title: string; text: string }) {
  return (
    <ChartCard>
      <div className="column items-center w-full q-pa-xl gap-0">
        <div className="text-subtitle1 text-weight-medium">{title}</div>
        <div className="text-grey-6">{text}</div>
      </div>
    </ChartCard>
  )
}

export function SportsPage() {
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [range, setRange] = useState<Range>('12m')
  const [dynamics, setDynamics] = useState<Dynamics>('avg_cadence')
  const [rideMetric, setRideMetric] = useState<RideMetric>('speed')
  const [swimMetric, setSwimMetric] = useState<SwimMetric>('pace')
  const latest = useLatestRequest()

  useEffect(() => latest(api.get<TrainingOverview>('/training'), setOverview), [latest])

  const view = useMemo(() => (overview ? sportsView(overview, range) : null), [overview, range])

  // Charts behind a toggle are rebuilt on their own, without redoing the whole page
  const dynamicsTrend = useMemo(() => view && dynamicsChart(view, dynamics), [view, dynamics])
  const rideTrend = useMemo(() => view && rideChart(view, rideMetric), [view, rideMetric])
  const swimTrend = useMemo(() => view && swimChart(view, swimMetric), [view, swimMetric])

  if (!overview || !view) return <PageLoading />
  const period = view.from ? ' in this period' : ''

  return (
    <>
      <PageHeader icon="sports" kicker="Insights" title="Sports" subtitle="Multisport, running, cycling and swimming, discipline by discipline.">
        <Toggle<Range>
          label="Range"
          value={range}
          onChange={setRange}
          options={[
            ['3m', '3 months'],
            ['12m', '12 months'],
            ['all', 'All'],
          ]}
        />
      </PageHeader>

      {!view.hasEvents && !view.hasRuns && !view.hasRides && !view.hasSwims && (
        <div className="text-grey-6 q-mt-xl">No multisport, running, cycling or swimming activities yet.</div>
      )}

      {/* ── Multisport ── */}
      {(view.hasEvents || view.bricks.length > 0) && (
        <>
          <SectionHeading icon="workspaces">Multisport</SectionHeading>
          {view.events.length ? (
            <>
              <div className="w-full graphs-grid">
                <ChartCard caption={SPORTS_CAPTIONS.eventSplits}>
                  <ChartPlot chart={view.eventSplits} />
                </ChartCard>
                <ChartCard caption={SPORTS_CAPTIONS.eventsPerYear}>
                  <ChartPlot chart={view.eventsPerYear} />
                </ChartCard>
              </div>
              <ChartCard>
                <div className="text-subtitle1 text-weight-medium q-mb-sm">Events</div>
                <div className="w-full" style={{ overflowX: 'auto' }}>
                  <EventTable events={view.events} />
                </div>
              </ChartCard>
            </>
          ) : (
            view.hasEvents && <EmptyCard title="Multisport events" text={`No triathlons, duathlons or other multisport events${period}.`} />
          )}
          <ChartCard caption={SPORTS_CAPTIONS.bricks}>
            {view.bricks.length ? (
              <div className="column w-full gap-2">
                <ChartPlot chart={view.brickChart} height={300} />
                <div className="w-full" style={{ overflowX: 'auto' }}>
                  <BrickTable bricks={view.bricks} />
                </div>
              </div>
            ) : (
              <div className="column items-center w-full q-pa-xl gap-0">
                <div className="text-subtitle1 text-weight-medium">Brick runs</div>
                <div className="text-grey-6">No brick runs yet{period}.</div>
              </div>
            )}
          </ChartCard>
        </>
      )}

      {/* ── Running ── */}
      {view.hasRuns && (
        <>
          <SectionHeading icon="directions_run">Running</SectionHeading>
          <div className="w-full graphs-grid">
            <ChartCard caption={SPORTS_CAPTIONS.runVolume}>
              <ChartPlot chart={view.runVolume} />
            </ChartCard>
            <ChartCard caption={SPORTS_CAPTIONS.runPace}>
              <ChartPlot chart={view.runPace} />
            </ChartCard>
            <ChartCard caption={SPORTS_CAPTIONS.efficiency}>
              <ChartPlot chart={view.efficiency} />
            </ChartCard>
            <ChartCard
              controls={
                <Toggle<Dynamics>
                  label="Running dynamics"
                  value={dynamics}
                  onChange={setDynamics}
                  options={metricOptions(DYNAMICS)}
                />
              }
            >
              {dynamicsTrend && <ChartPlot chart={dynamicsTrend} />}
            </ChartCard>
            <ChartCard caption={SPORTS_CAPTIONS.heat}>
              <ChartPlot chart={view.heat} />
            </ChartCard>
            <ChartCard caption={SPORTS_CAPTIONS.gap}>
              <ChartPlot chart={view.gap} />
            </ChartCard>
          </div>
        </>
      )}

      {/* ── Cycling ── */}
      {view.hasRides && (
        <>
          <SectionHeading icon="directions_bike">Cycling</SectionHeading>
          <div className="w-full graphs-grid">
            <ChartCard caption={SPORTS_CAPTIONS.rideVolume}>
              <ChartPlot chart={view.rideVolume} />
            </ChartCard>
            <ChartCard
              controls={
                <Toggle<RideMetric>
                  label="Ride metric"
                  value={rideMetric}
                  onChange={setRideMetric}
                  options={metricOptions(RIDE_METRICS)}
                />
              }
              caption={SPORTS_CAPTIONS.ride[rideMetric]}
            >
              {rideTrend && <ChartPlot chart={rideTrend} />}
            </ChartCard>
          </div>
        </>
      )}

      {/* ── Swimming ── */}
      {view.hasSwims && (
        <>
          <SectionHeading icon="pool">Swimming</SectionHeading>
          <div className="w-full graphs-grid">
            <ChartCard caption={SPORTS_CAPTIONS.swimVolume}>
              <ChartPlot chart={view.swimVolume} />
            </ChartCard>
            <ChartCard
              controls={
                <Toggle<SwimMetric>
                  label="Swim metric"
                  value={swimMetric}
                  onChange={setSwimMetric}
                  options={metricOptions(SWIM_METRICS)}
                />
              }
              caption={SPORTS_CAPTIONS.swim[swimMetric]}
            >
              {swimTrend && <ChartPlot chart={swimTrend} />}
            </ChartCard>
          </div>
        </>
      )}
    </>
  )
}
