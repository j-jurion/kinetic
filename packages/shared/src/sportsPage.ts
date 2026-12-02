// The Sports page's calculations, shared by the web and mobile apps: both render the same view,
// charts and captions per discipline (multisport, running, cycling, swimming); only the cards
// and controls around them differ.
import { formatDate, sportColor, sportLabel } from './format'
import { formatClock, formatSpeed } from './speed'
import {
  aerobicEfficiency,
  brickRuns,
  disciplineActivities,
  gradeAdjustedRuns,
  heatVsPace,
  inRange,
  isMultisportParent,
  isRun,
  rangeStart,
  runField,
  speedOf,
} from './training'
import type { Range } from './training'
import {
  eventsPerYear,
  isRide,
  isSwim,
  multisportEvents,
  paceValues,
  rideValues,
  swimValues,
  weeklyVolume,
} from './sports'
import type { MultisportEvent, RideMetric, SwimMetric } from './sports'
import type { TrainingActivity, TrainingOverview } from './types'
import { brickChart, gradeAdjustedChart, heatChart, trendChart } from './charts/training'
import type { Chart } from './charts/training'
import { eventSplitsChart, eventsPerYearChart, volumeChart } from './charts/sports'

export type { RideMetric, SwimMetric }
export type Dynamics = 'avg_step_length' | 'avg_ground_contact' | 'avg_vertical_oscillation' | 'avg_cadence'

export const DYNAMICS: Record<Dynamics, { label: string; title: string; format: string; unit: string }> = {
  avg_cadence: { label: 'Cadence', title: 'Cadence (spm)', format: '.0f', unit: 'spm' },
  avg_step_length: { label: 'Step length', title: 'Step length (m)', format: '.2f', unit: 'm' },
  avg_ground_contact: { label: 'Ground contact', title: 'Ground contact time (ms)', format: '.0f', unit: 'ms' },
  avg_vertical_oscillation: { label: 'Vertical osc.', title: 'Vertical oscillation (cm)', format: '.1f', unit: 'cm' },
}

interface MetricConfig {
  label: string
  title: string
  yTitle: string
  format: string
  unit: string
  pace?: boolean
}

export const RIDE_METRICS: Record<RideMetric, MetricConfig> = {
  speed: { label: 'Speed', title: 'Average speed', yTitle: 'Speed (km/h)', format: '.1f', unit: 'km/h' },
  power: { label: 'Power', title: 'Average power', yTitle: 'Power (W)', format: '.0f', unit: 'W' },
  efficiency: { label: 'Efficiency', title: 'Efficiency factor', yTitle: 'Watts per bpm', format: '.2f', unit: 'W/bpm' },
  cadence: { label: 'Cadence', title: 'Cadence', yTitle: 'Cadence (rpm)', format: '.0f', unit: 'rpm' },
}

export const SWIM_METRICS: Record<SwimMetric, MetricConfig> = {
  pace: { label: 'Pace', title: 'Swim pace', yTitle: 'Pace (min/100 m)', format: '', unit: '/100 m', pace: true },
  swolf: { label: 'SWOLF', title: 'SWOLF', yTitle: 'SWOLF', format: '.0f', unit: '' },
  stroke_rate: { label: 'Stroke rate', title: 'Stroke rate', yTitle: 'Strokes / min', format: '.0f', unit: 'spm' },
}

/** The subpages of the Sports page, in tab order; the key is also the route: /sports/<key>. */
export type SportKey = 'multisport' | 'running' | 'cycling' | 'swimming'

export const SPORT_TABS: { key: SportKey; label: string; icon: string; color: string }[] = [
  { key: 'multisport', label: 'Multisport', icon: 'workspaces', color: sportColor('triathlon') },
  { key: 'running', label: 'Running', icon: 'directions_run', color: sportColor('running') },
  { key: 'cycling', label: 'Cycling', icon: 'directions_bike', color: sportColor('cycling') },
  { key: 'swimming', label: 'Swimming', icon: 'pool', color: sportColor('swimming') },
]

export const isSportKey = (value: string | null | undefined): value is SportKey =>
  SPORT_TABS.some((t) => t.key === value)

const MATCH: Record<Exclude<SportKey, 'multisport'>, (a: TrainingActivity) => boolean> = {
  running: isRun,
  cycling: isRide,
  swimming: isSwim,
}

/** Whether the athlete has anything to show for the sport, in any range. */
export function hasSport(view: SportsView, sport: SportKey): boolean {
  if (sport === 'multisport') return view.hasEvents || view.bricks.length > 0
  if (sport === 'running') return view.hasRuns
  if (sport === 'cycling') return view.hasRides
  return view.hasSwims
}

/** The tabs to show: the sports with activities (all four when there are none at all). */
export function sportTabs(view: SportsView) {
  const shown = SPORT_TABS.filter((t) => hasSport(view, t.key))
  return shown.length ? shown : SPORT_TABS
}

export interface SportSummary {
  /** Events for multisport, sessions (multisport legs included) otherwise. */
  count: number
  /** Metres. */
  distance: number
  seconds: number
}

/** The numbers at the top of a sport's tab, for the range on the page. */
export function sportSummary(view: SportsView, sport: SportKey): SportSummary {
  if (sport === 'multisport') {
    return {
      count: view.events.length,
      distance: view.events.reduce((s, e) => s + (e.event.distance_meters ?? 0), 0),
      seconds: view.events.reduce((s, e) => s + e.totalSeconds, 0),
    }
  }
  const list = view.legs.filter((a) => MATCH[sport](a) && inRange(a.date, view.from))
  return {
    count: list.length,
    distance: list.reduce((s, a) => s + (a.distance_meters ?? 0), 0),
    seconds: list.reduce((s, a) => s + (a.moving_seconds || 0), 0),
  }
}

/** A total time as "61h 58m" or "45m": seconds would only be noise. */
function totalTime(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  return h ? `${h}h ${String(minutes % 60).padStart(2, '0')}m` : `${minutes}m`
}

/** The summary as [label, value] stat tiles. */
export function summaryStats(sport: SportKey, summary: SportSummary): [string, string][] {
  return [
    [sport === 'multisport' ? 'Events' : 'Sessions', String(summary.count)],
    ['Distance', `${(summary.distance / 1000).toFixed(sport === 'swimming' ? 1 : 0)} km`],
    [sport === 'multisport' ? 'Total time' : 'Moving time', totalTime(summary.seconds)],
  ]
}

/** Toggle options from a metric table such as RIDE_METRICS, as [key, label] pairs. */
export const metricOptions = <K extends string>(metrics: Record<K, { label: string }>): [K, string][] =>
  (Object.keys(metrics) as K[]).map((key) => [key, metrics[key].label])

/** Everything the Sports page shows for a range, computed once per load or range change. */
export function sportsView(overview: TrainingOverview, range: Range, today = new Date()) {
  const all: TrainingActivity[] = overview.activities
  const from = rangeStart(range, today)
  // Per-discipline numbers use the legs of multisport events instead of the events themselves
  const legs = disciplineActivities(all)
  const shown = (date: string) => inRange(date, from)

  // ── Multisport ──
  const events = multisportEvents(all).filter((e) => shown(e.event.date))
  const bricks = brickRuns(legs).filter((b) => shown(b.activity.date))

  return {
    from,
    legs,
    hasEvents: all.some(isMultisportParent),
    hasRuns: legs.some(isRun),
    hasRides: legs.some(isRide),
    hasSwims: legs.some(isSwim),

    events,
    eventSplits: eventSplitsChart(events),
    eventsPerYear: eventsPerYearChart(eventsPerYear(events)),
    bricks,
    brickChart: brickChart(bricks),

    runVolume: volumeChart(weeklyVolume(legs, isRun, from, today), {
      title: 'Weekly running distance',
      color: sportColor('running'),
      unit: 'km',
      longestLabel: 'Longest run',
    }),
    runPace: trendChart(paceValues(legs, isRun, 1000), from, {
      title: 'Running pace',
      yTitle: 'Pace (min/km)',
      color: sportColor('running'),
      format: '',
      unit: '/km',
      pace: true,
    }),
    efficiency: trendChart(aerobicEfficiency(legs), from, {
      title: 'Aerobic efficiency',
      yTitle: 'm/min per bpm',
      color: sportColor('running'),
      format: '.2f',
      unit: 'm/min/bpm',
    }),
    heat: heatChart(heatVsPace(legs).filter((p) => shown(p.activity.date))),
    gap: gradeAdjustedChart(gradeAdjustedRuns(legs).filter((r) => shown(r.activity.date))),

    rideVolume: volumeChart(weeklyVolume(legs, isRide, from, today), {
      title: 'Weekly cycling distance',
      color: sportColor('cycling'),
      unit: 'km',
      longestLabel: 'Longest ride',
    }),

    swimVolume: volumeChart(weeklyVolume(legs, isSwim, from, today), {
      title: 'Weekly swimming distance',
      color: sportColor('swimming'),
      unit: 'm',
      longestLabel: 'Longest swim',
    }),
  }
}

export type SportsView = ReturnType<typeof sportsView>

/** The running-dynamics trend for the chosen metric. */
export function dynamicsChart(view: SportsView, dynamics: Dynamics): Chart {
  const config = DYNAMICS[dynamics]
  return trendChart(runField(view.legs, dynamics), view.from, {
    title: `Running dynamics – ${config.label.toLowerCase()}`,
    yTitle: config.title,
    color: sportColor('trail_running'),
    format: config.format,
    unit: config.unit,
  })
}

const metricChart = (config: MetricConfig, values: Parameters<typeof trendChart>[0], from: Date | null, color: string) =>
  trendChart(values, from, { title: config.title, yTitle: config.yTitle, color, format: config.format, unit: config.unit, pace: config.pace })

/** The ride trend for the chosen metric: speed, power, efficiency factor or cadence. */
export function rideChart(view: SportsView, metric: RideMetric): Chart {
  return metricChart(RIDE_METRICS[metric], rideValues(view.legs, metric), view.from, sportColor('cycling'))
}

/** The swim trend for the chosen metric: pace per 100 m, SWOLF or stroke rate. */
export function swimChart(view: SportsView, metric: SwimMetric): Chart {
  return metricChart(SWIM_METRICS[metric], swimValues(view.legs, metric), view.from, sportColor('swimming'))
}

export interface EventRow {
  /** The event, to link to. */
  id: number
  date: string
  name: string
  type: string
  total: string
  /** Time and pace or speed per discipline, '–' without that leg. */
  swim: string
  bike: string
  run: string
  transitions: string
}

/** A leg's time with its pace or speed, e.g. "28:14 · 1:52 /100m". */
function legText(event: MultisportEvent, discipline: 'Swim' | 'Bike' | 'Run'): string {
  const legs = event.legs.filter((l) => l.discipline === discipline)
  if (!legs.length) return '–'
  const seconds = legs.reduce((s, l) => s + l.seconds, 0)
  // Several legs of one discipline (a run-bike-run duathlon) show their combined time only
  const speed = legs.length === 1 ? speedOf(legs[0].activity) : null
  return speed ? `${formatClock(seconds)} · ${formatSpeed(speed, legs[0].activity.sport)}` : formatClock(seconds)
}

/** The events table, newest first. */
export function eventRows(events: MultisportEvent[]): EventRow[] {
  return [...events].reverse().map((e) => ({
    id: e.event.id,
    date: formatDate(e.event.date),
    name: e.event.name,
    type: sportLabel(e.event.sport),
    total: formatClock(e.totalSeconds),
    swim: legText(e, 'Swim'),
    bike: legText(e, 'Bike'),
    run: legText(e, 'Run'),
    transitions: e.transitionSeconds > 0 ? formatClock(e.transitionSeconds) : '–',
  }))
}

/** Explanations under the Sports charts. */
export const SPORTS_CAPTIONS = {
  eventSplits: 'Time per leg of each triathlon, duathlon or other multisport event; transitions are the time between the legs.',
  eventsPerYear: 'Multisport events per year in the selected range.',
  bricks:
    'Runs straight off the bike: multisport run legs after a ride, or runs starting within 30 minutes of a ride ending. ' +
    'Compared with the average pace of your other runs within ±30% of the distance.',
  runVolume: 'Running and trail running per week, including the run legs of multisport events. The dotted line is the longest run.',
  runPace: 'Average moving pace of every run of 5 minutes or more. Races, intervals and easy runs all count, so look at the average line.',
  efficiency:
    'Speed (metres per minute) per heartbeat on steady runs; races, intervals and tempo runs are left out. Higher = more speed per heartbeat.',
  heat:
    'A Garmin watch measures temperature on the wrist, which reads warm (body heat, sun); Apple Health workouts use the weather at the time.',
  gap: 'Grade-adjusted pace (GAP) is the flat-ground equivalent effort. Shown for trail runs and runs with at least 15 m of climbing per km.',
  rideVolume: 'Rides per week, including the bike legs of multisport events. The dotted line is the longest ride.',
  ride: {
    speed: 'Average moving speed of rides of 10 minutes or more; hills, wind and group rides all change it.',
    power: 'Average power of rides recorded with a power meter.',
    efficiency:
      'Efficiency factor: normalized power (or average power) per heartbeat. Rising on comparable rides means your aerobic fitness improves.',
    cadence: 'Average pedalling cadence in revolutions per minute.',
  } satisfies Record<RideMetric, string>,
  swimVolume: 'Swims per week, including the swim legs of multisport events. The dotted line is the longest swim.',
  swim: {
    pace: 'Average moving pace per 100 m, pool and open water together.',
    swolf: 'SWOLF is the seconds plus strokes per length: lower is more efficient.',
    stroke_rate: 'Average strokes per minute.',
  } satisfies Record<SwimMetric, string>,
}
