// The Sports page's calculations, shared by the web and mobile apps: both render the same view,
// charts and captions per discipline (multisport, running, cycling, swimming); only the cards
// and controls around them differ.
import { formatDate, sportColor, sportLabel } from '../format/format'
import { formatClock, formatSpeed } from '../format/speed'
import {
  aerobicEfficiency,
  disciplineActivities,
  gradeAdjustedRuns,
  heatVsPace,
  inRange,
  isRun,
  rangeStart,
  runField,
  speedOf,
  vo2maxValues,
} from './training'
import type { Range } from './training'
import {
  SPORT_KEYS,
  availableSports,
  eventsPerYear,
  isRide,
  isSwim,
  legDisciplines,
  legHeartRates,
  legPerformance,
  multisportEvents,
  paceValues,
  rideValues,
  sportSummary,
  swimValues,
  weeklyVolume,
} from '../format/sports'
import type { LegDiscipline, MultisportEvent, RideMetric, SportKey, SportSummary, SwimMetric } from '../format/sports'
import type { MultisportEvent as RecordedEvent, RaceRow, TrainingActivity, TrainingOverview } from '../core/types'
import { breakdownEvents } from './performance'
import type { BreakdownEvent } from './performance'
import { gradeAdjustedChart, heatChart, trendChart } from '../charts/training'
import type { Chart } from '../charts/training'
import { eventsPerYearChart, legHeartRateChart, legTrendChart, volumeChart } from '../charts/sports'

export type { LegDiscipline, RideMetric, SportKey, SportSummary, SwimMetric }
export { SPORT_TABS, isSportKey, summaryStats } from '../format/sports'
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

  return {
    from,
    legs,
    /** The sports that get a tab, in tab order. */
    sports: availableSports(all),
    /** The numbers at the top of each sport's tab, for the range. */
    summaries: Object.fromEntries(SPORT_KEYS.map((key) => [key, sportSummary(all, key, from)])) as Record<SportKey, SportSummary>,

    events,
    /** The swim, bike and run disciplines the leg trend can show, in that order. */
    legDisciplines: legDisciplines(events),
    legHeartRate: legHeartRateChart(legHeartRates(events)),
    eventsPerYear: eventsPerYearChart(eventsPerYear(events)),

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
    vo2max: trendChart(vo2maxValues(legs), from, {
      title: 'VO2max (watch estimate)',
      yTitle: 'VO2max (ml/kg/min)',
      color: sportColor('running'),
      format: '.1f',
      unit: 'ml/kg/min',
    }),
    /** Whether any run has a VO2max from the watch; the chart is hidden otherwise. */
    hasVo2max: vo2maxValues(legs).length > 0,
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

/** The chosen leg for the trend when the range has it, else the run, else the first with data. */
export const shownLeg = (view: SportsView, chosen: LegDiscipline): LegDiscipline =>
  view.legDisciplines.includes(chosen) ? chosen : view.legDisciplines.includes('Run') ? 'Run' : (view.legDisciplines[0] ?? 'Run')

/** The pace or speed of each event's swim, bike or run leg over time. */
export function legChart(view: SportsView, legDiscipline: LegDiscipline): Chart {
  return legTrendChart(legPerformance(view.events, legDiscipline), legDiscipline)
}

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

/**
 * The triathlons and duathlons for the breakdown and transition charts, oldest first, from the
 * start of the range on: official race splits where typed in, else the legs the watch recorded.
 */
export function breakdownInRange(races: RaceRow[], recorded: RecordedEvent[], from: Date | null): BreakdownEvent[] {
  return breakdownEvents(races, recorded).filter((e) => inRange(e.date, from))
}

/** Explanations under the Sports charts. */
export const SPORTS_CAPTIONS = {
  eventsPerYear: 'Multisport events per year in the selected range.',
  breakdown: 'Each event leg by leg, in the order raced. Official race splits are used where you entered them.',
  transitions: 'T1 (swim or run to bike) and T2 (bike to run) over time: shorter is quicker through transition.',
  leg: {
    Swim: 'Average pace of the swim leg of each event. Open water, currents and wetsuits all change it, so compare like with like.',
    Bike: 'Average speed of the bike leg of each event. Course profile and wind matter as much as fitness.',
    Run: 'Average pace of the run legs of each event, run on tired legs off the bike (or after the first run of a duathlon).',
  } satisfies Record<LegDiscipline, string>,
  legHeartRate: 'Average heart rate of the swim, bike and run of each event: how hard you raced each leg relative to the others.',
  runVolume: 'Running and trail running per week, including the run legs of multisport events. The dotted line is the longest run.',
  runPace: 'Average moving pace of every run of 5 minutes or more. Races, intervals and easy runs all count, so look at the average line.',
  efficiency:
    'Speed (metres per minute) per heartbeat on steady runs; races, intervals and tempo runs are left out. Higher = more speed per heartbeat.',
  vo2max:
    "Your Garmin watch's own VO2max estimate after each run, read from the activity file. " +
    'It moves slowly; a rising trend means your aerobic fitness improves.',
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
