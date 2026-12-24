import { filteredUrl, formatDistance, isSwimming } from '../format/format'
import type { PowerMetric } from '../core/types'

export type StandoutMetric = 'elevation' | 'distance'
export type TopMetric = StandoutMetric | PowerMetric

/** A number of the ranked activities, as a table column. */
export interface MetricColumn {
  field: 'elevation_gain_meters' | 'distance_meters' | 'power_watts' | 'watts_per_kg'
  column: string
  format: (value: number, sport?: string | null) => string
}

export interface TopMetricConfig extends MetricColumn {
  cardTitle: string
  pageTitle: string
  /** What the ranking has no activities with, e.g. "elevation data". */
  dataLabel: string
  /** The column next to the ranked one. */
  other: MetricColumn
  bestLabel: string
  /** Left out when adding the values up means nothing, as for watts. */
  total?: { label: string; format: (value: number, sport?: string | null) => string }
  icon: string
}

const formatElevation = (value: number) => `${value.toFixed(0)} m`
const formatTotalDistance = (value: number, sport?: string | null) =>
  isSwimming(sport) ? `${value.toFixed(0)} m` : `${(value / 1000).toFixed(0)} km`

const ELEVATION: MetricColumn = { field: 'elevation_gain_meters', column: 'Elevation', format: formatElevation }
const DISTANCE: MetricColumn = { field: 'distance_meters', column: 'Distance', format: formatDistance }
const WATTS: MetricColumn = { field: 'power_watts', column: 'Power', format: (value) => `${Math.round(value)} W` }
const WATTS_PER_KG: MetricColumn = { field: 'watts_per_kg', column: 'W/kg', format: (value) => value.toFixed(2) }

const powerMetric = (cardTitle: string, pageTitle: string): TopMetricConfig => ({
  ...WATTS,
  cardTitle,
  pageTitle,
  dataLabel: 'power data for this record',
  other: WATTS_PER_KG,
  bestLabel: 'Best',
  icon: 'bolt',
})

/** The rankings under "Standout achievements". */
export const STANDOUT_METRICS: StandoutMetric[] = ['elevation', 'distance']
/** The cycling power records, in the order they are shown. */
export const POWER_METRICS: PowerMetric[] = ['power-1min', 'power-5min', 'power-20min', 'power-60min', 'normalized-power']

export const TOP_METRICS: Record<TopMetric, TopMetricConfig> = {
  elevation: {
    cardTitle: 'Most Elevation',
    pageTitle: 'Most elevation gained',
    ...ELEVATION,
    dataLabel: 'elevation data',
    other: DISTANCE,
    bestLabel: 'Highest',
    total: { label: 'Total climb', format: formatElevation },
    icon: 'landscape',
  },
  distance: {
    cardTitle: 'Longest Activities',
    pageTitle: 'Longest activities',
    ...DISTANCE,
    dataLabel: 'distance data',
    other: ELEVATION,
    bestLabel: 'Longest',
    total: { label: 'Total distance', format: formatTotalDistance },
    icon: 'straighten',
  },
  'power-1min': powerMetric('1 min', 'Best 1-minute power'),
  'power-5min': powerMetric('5 min', 'Best 5-minute power'),
  'power-20min': powerMetric('20 min', 'Best 20-minute power'),
  'power-60min': powerMetric('1 hour', 'Best 1-hour power'),
  'normalized-power': powerMetric('Normalized power', 'Best normalized power'),
}

export const topActivitiesUrl = (metric: TopMetric, sport?: string | null, year?: number | null) =>
  filteredUrl(`/best-efforts/top/${metric}`, sport, year)

/** "3.45 W/kg" under a power record, or nothing without a known weight. */
export const powerDetail = (ride: { watts_per_kg?: number | null }) =>
  ride.watts_per_kg ? `${ride.watts_per_kg.toFixed(2)} W/kg` : undefined
