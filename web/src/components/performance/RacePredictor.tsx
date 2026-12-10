import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { distanceLabel, formatDate, formatDuration, formatPace } from '@kinetic/shared/format/format'
import { PREDICTION_TARGETS, sameDistance } from '@kinetic/shared/training/performance'
import { signedDuration } from '@kinetic/shared/goals/goals'
import { HISTORY_WEEKS, methodAvailability, predictionHistory, predictRaceTimes } from '@kinetic/shared/goals/predictionMethods'
import type { PredictedRace } from '@kinetic/shared/goals/predictionMethods'
import { predictionChart } from '@kinetic/shared/charts/campaigns'
import type { BestEffortRow, TrainingActivity, TrainingOverview } from '@kinetic/shared/core/types'
import { ChartCard, Toggle } from '../ChartCard'
import { MethodPicker, usePredictionMethod, useTandaEffect } from '../MethodPicker'
import { Plot } from '../Plot'
import { Icon } from '../icons'
import { SectionHeading } from './SectionHeading'

const MARATHON = 42195

function PredictionTile({ race, sport }: { race: PredictedRace; sport: string }) {
  const { target, prediction, record } = race
  const { seconds, source, weeklyMeters } = prediction
  // Against the PR: negative is faster
  const diff = record ? Math.round(seconds - record.duration_seconds) : null
  return (
    <div className="card w-full q-pa-md trophy-tile perf-prediction-tile">
      <div className="row items-center no-wrap gap-2 trophy-tile-heading">
        <Icon name="timer" size={18} className="trophy-record-icon shrink-0" />
        <span className="trophy-record-label">{distanceLabel(target, sport)}</span>
      </div>
      <div className="row items-baseline gap-3 q-mt-sm">
        <div className="trophy-value">{formatDuration(Math.round(seconds))}</div>
        {diff !== null && (
          <span
            className={`perf-diff ${diff < 0 ? 'perf-diff--faster' : diff > 0 ? 'perf-diff--slower' : 'text-grey-6'}`}
            title={diff < 0 ? 'Faster than your PR' : diff > 0 ? 'Slower than your PR' : 'Same as your PR'}
          >
            {signedDuration(diff)}
          </span>
        )}
      </div>
      <div className="row items-center gap-2 q-mt-sm">
        <span className="trophy-detail">{formatPace(target, seconds, sport)}</span>
      </div>
      <div className="column w-full gap-0 trophy-tile-footer">
        <div className="separator q-mb-sm" />
        <div className="row items-center justify-between no-wrap gap-2 w-full">
          <span className="text-caption trophy-date">Current PR</span>
          {record ? (
            <Link to={`/activity/${record.activity_id}`} className="perf-link text-weight-bold">
              {formatDuration(record.duration_seconds)}
            </Link>
          ) : (
            <span className="text-caption trophy-date">none yet</span>
          )}
        </div>
        <div className="text-caption trophy-date q-mt-xs">
          {source ? (
            <>
              from your{' '}
              <Link to={`/activity/${source.activity_id}`} className="perf-link">
                {distanceLabel(source.distance_meters, sport)} of {formatDate(source.date)}
              </Link>{' '}
              ({formatDuration(source.duration_seconds)})
            </>
          ) : (
            <>from your {Math.round((weeklyMeters ?? 0) / 1000)} km a week of the last 8 weeks</>
          )}
        </div>
      </div>
    </div>
  )
}

/** Race-time predictions by the picked method, today and over the last year. */
export function RacePredictor({ efforts, sport }: { efforts: BestEffortRow[]; sport: string }) {
  const [runs, setRuns] = useState<TrainingActivity[] | null>(null)
  const [distance, setDistance] = useState(MARATHON)
  useEffect(() => {
    api
      .get<TrainingOverview>('/training')
      .then((t) => setRuns(t.activities))
      .catch(() => setRuns([]))
  }, [])
  const goalSport = sport === 'trail_running' ? 'trail_running' : 'running'
  // The marathon, so the training-volume method can be offered
  const methods = useMemo(
    () => (runs ? methodAvailability({ sport: goalSport, distance_meters: MARATHON }, runs, efforts) : []),
    [runs, efforts, goalSport],
  )
  const method = usePredictionMethod(methods)
  const tanda = useTandaEffect()
  const races = useMemo(() => (runs ? predictRaceTimes(method, sport, efforts, runs, undefined, tanda) : []), [method, sport, efforts, runs, tanda])
  // The training-volume method only predicts the marathon
  const shown = races.some((r) => sameDistance(r.target, distance)) ? distance : (races[races.length - 1]?.target ?? distance)
  const points = useMemo(() => (runs ? predictionHistory(method, sport, shown, efforts, runs, undefined, tanda) : []), [method, sport, shown, efforts, runs, tanda])
  const race = races.find((r) => sameDistance(r.target, shown)) ?? null
  const record = race?.record ?? null
  const chart = useMemo(
    () =>
      predictionChart(points, record?.duration_seconds ?? null, {
        title: `Predicted ${distanceLabel(shown, sport)}`,
        targetLabel: 'PR',
        dateFormat: '%b %Y',
      }),
    [points, record, shown, sport],
  )
  if (!runs || !methods.some((m) => m.available)) return null
  const distances = PREDICTION_TARGETS.filter((t) => races.some((r) => sameDistance(r.target, t)))
  return (
    <div className="column w-full gap-3">
      <SectionHeading icon="speed" title="Race predictor" caption="Your race times today, from your best efforts of 3 km or more of the last year and your training." />
      <MethodPicker methods={methods} value={method} />
      {distances.length > 1 && (
        <div className="row items-center gap-2 flex-wrap">
          <span className="text-body2 text-weight-bold">Distance</span>
          <Toggle
            label="Distance"
            value={String(shown)}
            options={distances.map((t): [string, string] => [String(t), distanceLabel(t, sport)])}
            onChange={(v) => setDistance(Number(v))}
          />
        </div>
      )}
      {race ? (
        <div className="perf-prediction-single">
          <PredictionTile race={race} sport={sport} />
        </div>
      ) : (
        <span className="text-caption text-grey-6">No efforts of 3 km or more in the last year to predict from yet.</span>
      )}
      {points.length > 0 && (
        <ChartCard
          caption={`The prediction at the end of each week of the last ${HISTORY_WEEKS} weeks, with what was known then; the dashed line is your PR.`}
        >
          <Plot data={chart[0]} layout={chart[1]} style={{ height: 320 }} />
        </ChartCard>
      )}
    </div>
  )
}
