// The Sports page: a tab per sport (multisport, running, cycling, swimming), with the same view,
// charts and captions as the web (packages/shared/src/sportsPage.ts), in mobile cards.
import { useMemo, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { formatDate } from '@kinetic/shared/format'
import { formatClock } from '@kinetic/shared/speed'
import type { Range } from '@kinetic/shared/training'
import { signed } from '@kinetic/shared/trainingPage'
import {
  DYNAMICS,
  RIDE_METRICS,
  SPORTS_CAPTIONS,
  SPORT_TABS,
  SWIM_METRICS,
  breakdownInRange,
  dynamicsChart,
  eventRows,
  isSportKey,
  metricOptions,
  rideChart,
  sportsView,
  summaryStats,
  swimChart,
} from '@kinetic/shared/sportsPage'
import type { Dynamics, RideMetric, SportKey, SportsView, SwimMetric } from '@kinetic/shared/sportsPage'
import { breakdownChart, breakdownHeight, transitionChart, withTransitions } from '@kinetic/shared/charts/races'
import type { MultisportEvent, RaceRow, TrainingOverview } from '@kinetic/shared/types'
import { ChartCard } from '../components/ChartCard'
import { Table } from '../components/Table'
import { Caption, Card, Loading, PageHeader, Screen, Stat, StatGrid, T, Toggle } from '../components/ui'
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

/** The triathlon & duathlon breakdown and, with two or more timed events, the transition trend. */
function RaceBreakdown({ from }: { from: Date | null }) {
  const { data: races } = useApi<RaceRow[]>('/races')
  // Triathlons and duathlons from their recorded legs, so no splits need typing in
  const { data: recorded } = useApi<MultisportEvent[]>('/multisport')
  const events = useMemo(() => (races && recorded ? breakdownInRange(races, recorded, from) : []), [races, recorded, from])
  const breakdown = useMemo(() => (events.length ? breakdownChart(events, false) : null), [events])
  const transitions = useMemo(() => {
    const timed = withTransitions(events)
    return timed.length >= 2 ? transitionChart(timed) : null
  }, [events])
  if (!breakdown) return null
  return (
    <>
      <ChartCard chart={breakdown} height={breakdownHeight(events.length, false)} caption={SPORTS_CAPTIONS.breakdown} />
      {transitions && <ChartCard chart={transitions} height={300} caption={SPORTS_CAPTIONS.transitions} />}
    </>
  )
}

function MultisportTab({ view }: { view: SportsView }) {
  const events = useMemo(() => eventRows(view.events), [view])
  const period = view.from ? ' in this period' : ''
  return (
    <>
      {events.length ? (
        <>
          <ChartCard chart={view.eventSplits} caption={SPORTS_CAPTIONS.eventSplits} />
          <ChartCard chart={view.eventsPerYear} caption={SPORTS_CAPTIONS.eventsPerYear} />
        </>
      ) : (
        <EmptyCard title="Multisport events" text={`No triathlons, duathlons or other multisport events${period}.`} />
      )}
      {/* Also for a race with typed-in splits but no recorded legs */}
      <RaceBreakdown from={view.from} />
      {events.length > 0 && (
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
  )
}

function RunningTab({ view }: { view: SportsView }) {
  const [dynamics, setDynamics] = useState<Dynamics>('avg_cadence')
  const dynamicsTrend = useMemo(() => dynamicsChart(view, dynamics), [view, dynamics])
  return (
    <>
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
  )
}

function CyclingTab({ view }: { view: SportsView }) {
  const [metric, setMetric] = useState<RideMetric>('speed')
  const trend = useMemo(() => rideChart(view, metric), [view, metric])
  return (
    <>
      <ChartCard chart={view.rideVolume} caption={SPORTS_CAPTIONS.rideVolume} />
      <ChartCard
        chart={trend}
        caption={SPORTS_CAPTIONS.ride[metric]}
        controls={<Toggle<RideMetric> value={metric} onChange={setMetric} options={metricOptions(RIDE_METRICS)} />}
      />
    </>
  )
}

function SwimmingTab({ view }: { view: SportsView }) {
  const [metric, setMetric] = useState<SwimMetric>('pace')
  const trend = useMemo(() => swimChart(view, metric), [view, metric])
  return (
    <>
      <ChartCard chart={view.swimVolume} caption={SPORTS_CAPTIONS.swimVolume} />
      <ChartCard
        chart={trend}
        caption={SPORTS_CAPTIONS.swim[metric]}
        controls={<Toggle<SwimMetric> value={metric} onChange={setMetric} options={metricOptions(SWIM_METRICS)} />}
      />
    </>
  )
}

function SportTab({ view, sport }: { view: SportsView; sport: SportKey }) {
  if (sport === 'multisport') return <MultisportTab view={view} />
  if (sport === 'running') return <RunningTab view={view} />
  if (sport === 'cycling') return <CyclingTab view={view} />
  return <SwimmingTab view={view} />
}

export default function SportsScreen() {
  // A link may open a sport directly: /sports?sport=cycling
  const params = useLocalSearchParams<{ sport?: string }>()
  const [range, setRange] = useState<Range>('12m')
  const [chosen, setChosen] = useState<SportKey | null>(isSportKey(params.sport) ? params.sport : null)
  const { data: overview, reload } = useApi<TrainingOverview>('/training')

  const view = useMemo(() => (overview ? sportsView(overview, range) : null), [overview, range])

  if (!overview || !view) return <Loading />
  const tabs = SPORT_TABS.filter((t) => view.sports.includes(t.key))
  const sport = chosen ?? tabs[0].key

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

      <Toggle<SportKey> value={sport} onChange={setChosen} options={tabs.map((t): [SportKey, string] => [t.key, t.label])} />
      <StatGrid>
        {summaryStats(sport, view.summaries[sport]).map(([label, value]) => (
          <Stat key={label} label={label} value={value} />
        ))}
      </StatGrid>
      {/* The key resets a tab's own toggles when switching sports */}
      <SportTab key={sport} view={view} sport={sport} />
    </Screen>
  )
}
