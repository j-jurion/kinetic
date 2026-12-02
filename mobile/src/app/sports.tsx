// The Sports page: multisport events, running, cycling and swimming, with the same view, charts
// and captions as the web (packages/shared/src/sportsPage.ts), in mobile cards.
import { useMemo, useState } from 'react'
import { router } from 'expo-router'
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
import type { Dynamics, RideMetric, SwimMetric } from '@kinetic/shared/sportsPage'
import type { TrainingOverview } from '@kinetic/shared/types'
import { ChartCard } from '../components/ChartCard'
import { Table } from '../components/Table'
import { Caption, Card, Loading, PageHeader, Screen, SectionHeading, T, Toggle } from '../components/ui'
import { useApi } from '../lib/useApi'

/** A short note in place of a chart card. */
function EmptyCard({ title, text }: { title: string; text: string }) {
  return (
    <Card>
      <T style={{ fontWeight: '600' }}>{title}</T>
      <Caption>{text}</Caption>
    </Card>
  )
}

export default function SportsScreen() {
  const [range, setRange] = useState<Range>('12m')
  const [dynamics, setDynamics] = useState<Dynamics>('avg_cadence')
  const [rideMetric, setRideMetric] = useState<RideMetric>('speed')
  const [swimMetric, setSwimMetric] = useState<SwimMetric>('pace')
  const { data: overview, reload } = useApi<TrainingOverview>('/training')

  const view = useMemo(() => (overview ? sportsView(overview, range) : null), [overview, range])
  const dynamicsTrend = useMemo(() => view && dynamicsChart(view, dynamics), [view, dynamics])
  const rideTrend = useMemo(() => view && rideChart(view, rideMetric), [view, rideMetric])
  const swimTrend = useMemo(() => view && swimChart(view, swimMetric), [view, swimMetric])
  const events = useMemo(() => (view ? eventRows(view.events) : []), [view])

  if (!overview || !view) return <Loading />
  const period = view.from ? ' in this period' : ''

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Insights" title="Sports" subtitle="Multisport, running, cycling and swimming, discipline by discipline.">
        <Toggle<Range>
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
        <Caption>No multisport, running, cycling or swimming activities yet.</Caption>
      )}

      {(view.hasEvents || view.bricks.length > 0) && (
        <>
          <SectionHeading icon="workspaces" title="Multisport" />
          {events.length ? (
            <>
              <ChartCard chart={view.eventSplits} caption={SPORTS_CAPTIONS.eventSplits} />
              <ChartCard chart={view.eventsPerYear} caption={SPORTS_CAPTIONS.eventsPerYear} />
              <Card>
                <T style={{ fontWeight: '600' }}>Events</T>
                <Table
                  rows={events}
                  rowKey={(row) => row.id}
                  onRowPress={(row) => router.push(`/activity/${row.id}`)}
                  columns={[
                    { label: 'Date', width: 84, render: (row) => row.date },
                    { label: 'Event', width: 130, render: (row) => row.name },
                    { label: 'Type', width: 80, render: (row) => row.type },
                    { label: 'Total', width: 70, align: 'right', render: (row) => row.total },
                    { label: 'Swim', width: 130, align: 'right', render: (row) => row.swim },
                    { label: 'Bike', width: 130, align: 'right', render: (row) => row.bike },
                    { label: 'Run', width: 130, align: 'right', render: (row) => row.run },
                    { label: 'Transitions', width: 84, align: 'right', render: (row) => row.transitions },
                  ]}
                />
              </Card>
            </>
          ) : (
            view.hasEvents && <EmptyCard title="Multisport events" text={`No triathlons, duathlons or other multisport events${period}.`} />
          )}
          {view.bricks.length ? (
            <ChartCard chart={view.brickChart} height={300} caption={SPORTS_CAPTIONS.bricks}>
              <Table
                rows={[...view.bricks].reverse()}
                rowKey={(b) => b.activity.id}
                onRowPress={(b) => router.push(`/activity/${b.activity.parent_id ?? b.activity.id}`)}
                columns={[
                  { label: 'Date', width: 84, render: (b) => formatDate(b.activity.date) },
                  { label: 'Run', width: 130, render: (b) => b.activity.name },
                  { label: 'Distance', width: 70, align: 'right', render: (b) => `${((b.activity.distance_meters ?? 0) / 1000).toFixed(1)} km` },
                  { label: 'Pace', width: 70, align: 'right', render: (b) => `${formatClock(b.pace)} /km` },
                  {
                    label: 'Normal',
                    width: 96,
                    align: 'right',
                    render: (b) => (b.normalPace !== null ? `${formatClock(b.normalPace)} /km (${b.normalCount})` : '–'),
                  },
                  { label: 'Diff', width: 70, align: 'right', render: (b) => (b.normalPace !== null ? `${signed(b.pace - b.normalPace)} s/km` : '–') },
                ]}
              />
            </ChartCard>
          ) : (
            <EmptyCard title="Brick runs" text={`No brick runs yet${period}.`} />
          )}
        </>
      )}

      {view.hasRuns && (
        <>
          <SectionHeading icon="directions_run" title="Running" />
          <ChartCard chart={view.runVolume} caption={SPORTS_CAPTIONS.runVolume} />
          <ChartCard chart={view.runPace} caption={SPORTS_CAPTIONS.runPace} />
          <ChartCard chart={view.efficiency} caption={SPORTS_CAPTIONS.efficiency} />
          <ChartCard
            chart={dynamicsTrend}
            controls={<Toggle<Dynamics> value={dynamics} onChange={setDynamics} options={metricOptions(DYNAMICS)} />}
          />
          <ChartCard chart={view.heat} caption={SPORTS_CAPTIONS.heat} />
          <ChartCard chart={view.gap} caption={SPORTS_CAPTIONS.gap} />
        </>
      )}

      {view.hasRides && (
        <>
          <SectionHeading icon="directions_bike" title="Cycling" />
          <ChartCard chart={view.rideVolume} caption={SPORTS_CAPTIONS.rideVolume} />
          <ChartCard
            chart={rideTrend}
            caption={SPORTS_CAPTIONS.ride[rideMetric]}
            controls={<Toggle<RideMetric> value={rideMetric} onChange={setRideMetric} options={metricOptions(RIDE_METRICS)} />}
          />
        </>
      )}

      {view.hasSwims && (
        <>
          <SectionHeading icon="pool" title="Swimming" />
          <ChartCard chart={view.swimVolume} caption={SPORTS_CAPTIONS.swimVolume} />
          <ChartCard
            chart={swimTrend}
            caption={SPORTS_CAPTIONS.swim[swimMetric]}
            controls={<Toggle<SwimMetric> value={swimMetric} onChange={setSwimMetric} options={metricOptions(SWIM_METRICS)} />}
          />
        </>
      )}
    </Screen>
  )
}
