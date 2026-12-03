// The Sports page: a tab per sport (multisport, running, cycling, swimming), each at /sports/<sport>.
// The view, charts and captions are shared with mobile (packages/shared/src/sportsPage.ts).
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Tab, Tabs } from '@mui/material'
import { api } from '../lib/api'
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
import { useLatestRequest } from '../lib/useLatestRequest'
import { ChartCard, Toggle } from '../components/ChartCard'
import { PageHeader } from '../components/PageHeader'
import { Plot } from '../components/Plot'
import type { Chart } from '@kinetic/shared/charts/training'
import { PageLoading } from '../components/PageLoading'
import { StickyFilters } from '../components/StickyFilters'
import { Stat } from '../components/fields'
import { Icon } from '../components/icons'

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

/** The triathlon & duathlon breakdown and, with two or more timed events, the transition trend. */
function RaceBreakdown({ from }: { from: Date | null }) {
  const [races, setRaces] = useState<RaceRow[] | null>(null)
  const [recorded, setRecorded] = useState<MultisportEvent[] | null>(null)
  const latestRaces = useLatestRequest()
  const latestRecorded = useLatestRequest()
  useEffect(() => latestRaces(api.get<RaceRow[]>('/races'), setRaces), [latestRaces])
  // Triathlons and duathlons from their recorded legs, so no splits need typing in
  useEffect(() => latestRecorded(api.get<MultisportEvent[]>('/multisport'), setRecorded), [latestRecorded])

  const events = useMemo(() => (races && recorded ? breakdownInRange(races, recorded, from) : []), [races, recorded, from])
  const breakdown = useMemo(() => (events.length ? breakdownChart(events, false) : null), [events])
  const transitions = useMemo(() => {
    const timed = withTransitions(events)
    return timed.length >= 2 ? transitionChart(timed) : null
  }, [events])

  if (!breakdown) return null
  return (
    <>
      <ChartCard caption={SPORTS_CAPTIONS.breakdown}>
        <ChartPlot chart={breakdown} height={breakdownHeight(events.length, false)} />
      </ChartCard>
      {transitions && (
        <ChartCard caption={SPORTS_CAPTIONS.transitions}>
          <ChartPlot chart={transitions} height={320} />
        </ChartCard>
      )}
    </>
  )
}

function MultisportSection({ view }: { view: SportsView }) {
  const period = view.from ? ' in this period' : ''
  return (
    <>
      {view.events.length ? (
        <div className="w-full graphs-grid">
          <ChartCard caption={SPORTS_CAPTIONS.eventSplits}>
            <ChartPlot chart={view.eventSplits} />
          </ChartCard>
          <ChartCard caption={SPORTS_CAPTIONS.eventsPerYear}>
            <ChartPlot chart={view.eventsPerYear} />
          </ChartCard>
        </div>
      ) : (
        <EmptyCard title="Multisport events" text={`No triathlons, duathlons or other multisport events${period}.`} />
      )}
      {/* Also for a race with typed-in splits but no recorded legs */}
      <RaceBreakdown from={view.from} />
      {view.events.length > 0 && (
        <ChartCard>
          <div className="text-subtitle1 text-weight-medium q-mb-sm">Events</div>
          <div className="w-full" style={{ overflowX: 'auto' }}>
            <EventTable events={view.events} />
          </div>
        </ChartCard>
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
  )
}

function RunningSection({ view }: { view: SportsView }) {
  const [dynamics, setDynamics] = useState<Dynamics>('avg_cadence')
  const dynamicsTrend = useMemo(() => dynamicsChart(view, dynamics), [view, dynamics])
  return (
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
      <ChartCard controls={<Toggle<Dynamics> label="Running dynamics" value={dynamics} onChange={setDynamics} options={metricOptions(DYNAMICS)} />}>
        <ChartPlot chart={dynamicsTrend} />
      </ChartCard>
      <ChartCard caption={SPORTS_CAPTIONS.heat}>
        <ChartPlot chart={view.heat} />
      </ChartCard>
      <ChartCard caption={SPORTS_CAPTIONS.gap}>
        <ChartPlot chart={view.gap} />
      </ChartCard>
    </div>
  )
}

function CyclingSection({ view }: { view: SportsView }) {
  const [metric, setMetric] = useState<RideMetric>('speed')
  const trend = useMemo(() => rideChart(view, metric), [view, metric])
  return (
    <div className="w-full graphs-grid">
      <ChartCard caption={SPORTS_CAPTIONS.rideVolume}>
        <ChartPlot chart={view.rideVolume} />
      </ChartCard>
      <ChartCard
        controls={<Toggle<RideMetric> label="Ride metric" value={metric} onChange={setMetric} options={metricOptions(RIDE_METRICS)} />}
        caption={SPORTS_CAPTIONS.ride[metric]}
      >
        <ChartPlot chart={trend} />
      </ChartCard>
    </div>
  )
}

function SwimmingSection({ view }: { view: SportsView }) {
  const [metric, setMetric] = useState<SwimMetric>('pace')
  const trend = useMemo(() => swimChart(view, metric), [view, metric])
  return (
    <div className="w-full graphs-grid">
      <ChartCard caption={SPORTS_CAPTIONS.swimVolume}>
        <ChartPlot chart={view.swimVolume} />
      </ChartCard>
      <ChartCard
        controls={<Toggle<SwimMetric> label="Swim metric" value={metric} onChange={setMetric} options={metricOptions(SWIM_METRICS)} />}
        caption={SPORTS_CAPTIONS.swim[metric]}
      >
        <ChartPlot chart={trend} />
      </ChartCard>
    </div>
  )
}

function SportSection({ view, sport }: { view: SportsView; sport: SportKey }) {
  if (sport === 'multisport') return <MultisportSection view={view} />
  if (sport === 'running') return <RunningSection view={view} />
  if (sport === 'cycling') return <CyclingSection view={view} />
  return <SwimmingSection view={view} />
}

/** The sport's numbers for the range as a row of stat tiles. */
function SportStats({ view, sport }: { view: SportsView; sport: SportKey }) {
  return (
    <div className="stat-grid">
      {summaryStats(sport, view.summaries[sport]).map(([label, value]) => (
        <Stat key={label} label={label} value={value} />
      ))}
    </div>
  )
}

export function SportsPage() {
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [range, setRange] = useState<Range>('12m')
  // Each sport is a subpage, /sports/running, so it can be bookmarked and the back button works
  const { sport: param } = useParams()
  const navigate = useNavigate()
  const latest = useLatestRequest()

  useEffect(() => latest(api.get<TrainingOverview>('/training'), setOverview), [latest])

  const view = useMemo(() => (overview ? sportsView(overview, range) : null), [overview, range])

  if (!overview || !view) return <PageLoading />
  if (param && !isSportKey(param)) return <Navigate to="/sports" replace />
  const tabs = SPORT_TABS.filter((t) => view.sports.includes(t.key))
  const sport: SportKey = isSportKey(param) ? param : tabs[0].key
  // A sport opened by its address keeps its tab, even without activities
  const shown = tabs.some((t) => t.key === sport) ? tabs : SPORT_TABS.filter((t) => t.key === sport || tabs.includes(t))

  const rangeToggle = (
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
  )

  return (
    <>
      <PageHeader icon="sports" kicker="Insights" title="Sports" subtitle="Multisport, running, cycling and swimming, discipline by discipline.">
        {rangeToggle}
      </PageHeader>
      <StickyFilters icon="sports" title="Sports">
        {rangeToggle}
      </StickyFilters>

      <div className="w-full" style={{ borderBottom: '1px solid var(--border)' }}>
        <Tabs value={sport} onChange={(_, key: SportKey) => navigate(`/sports/${key}`)} variant="scrollable" scrollButtons={false} aria-label="Sport">
          {shown.map((t) => (
            <Tab key={t.key} value={t.key} label={t.label} icon={<Icon name={t.icon} size={20} />} iconPosition="start" sx={{ minHeight: 48 }} />
          ))}
        </Tabs>
      </div>
      <SportStats view={view} sport={sport} />
      {/* The key resets a tab's own toggles when switching sports */}
      <SportSection key={sport} view={view} sport={sport} />
    </>
  )
}
