// The extras of a campaign page: its phases, the predicted finish time, tune-up races,
// comparing with another campaign, and a goal's pace band.
import { useEffect, useMemo, useState } from 'react'
import { Button, Dialog, DialogContent, MenuItem, TextField } from '@mui/material'
import { Link } from 'react-router-dom'
import { api, qs } from '../../lib/api'
import { activitySport, formatDate, formatDistance, formatDuration } from '@kinetic/shared/format/format'
import {
  PHASE_ADVICE,
  PHASE_COLORS,
  campaignTotals,
  currentOffset,
  effortSport,
  halves,
  phaseOn,
  phaseProgress,
  predictionText,
  predictionTrend,
  volumeText,
  splitTable,
  tuneUpGoal,
} from '@kinetic/shared/goals/campaignTools'
import type { CampaignPhase, SplitStrategy } from '@kinetic/shared/goals/campaignTools'
import { campaignWeeks } from '@kinetic/shared/goals/goals'
import type { CampaignWeek } from '@kinetic/shared/goals/goals'
import { campaignCompareChart, predictionChart } from '@kinetic/shared/charts/campaigns'
import type { BestEffortRow, Campaign, CampaignActivity, CampaignDetail, Goal, TrainingActivity, TrainingOverview } from '@kinetic/shared/core/types'
import { ChartCard, Toggle } from '../ChartCard'
import { Stat } from '../fields'
import { Icon, SportIcon } from '../icons'
import { useNotify } from '../Notify'
import { Plot } from '../Plot'
import { MethodPicker, usePredictionMethod, useTandaEffect } from '../MethodPicker'
import { methodAvailability } from '@kinetic/shared/goals/predictionMethods'

/**
 * The campaign's progress bar, split into its phases: each in its colour, filled up to today,
 * with the current phase marked and what it is for.
 */
export function PhaseProgress({ phases, totalWeeks }: { phases: CampaignPhase[]; totalWeeks: number }) {
  const current = phaseOn(phases)
  const now = new Date()
  return (
    <div className="column gap-2 w-full">
      <div className="phase-bar" role="list" aria-label="Campaign phases">
        {phases.map((p) => {
          const weeks = p.lastWeek - p.firstWeek + 1
          const done = phaseProgress(p, now)
          const on = current?.name === p.name
          return (
            <div
              key={p.name}
              role="listitem"
              aria-label={`${p.name}, week ${p.firstWeek}${weeks > 1 ? ` to ${p.lastWeek}` : ''}${on ? ', now' : done === 1 ? ', done' : ''}`}
              className={`phase-seg ${on ? 'phase-seg--current' : ''}`}
              style={{ flexGrow: weeks, '--phase': PHASE_COLORS[p.name] } as React.CSSProperties}
            >
              <div className="phase-track">
                <div className="phase-fill" style={{ width: `${done * 100}%` }} />
              </div>
              <span className="phase-name">{p.name}</span>
              <span className="phase-weeks">{weeks === 1 ? `Week ${p.firstWeek}` : `Weeks ${p.firstWeek}–${p.lastWeek}`}</span>
            </div>
          )
        })}
      </div>
      <div className="text-caption text-grey-6">
        {current ? PHASE_ADVICE[current.name] : `${totalWeeks} weeks, from base building to a taper before race day.`} Phases follow
        from the campaign&apos;s length and how long the main goal&apos;s race takes.
      </div>
    </div>
  )
}

/** The main goal's predicted finish time over the campaign, by the picked method. */
export function PredictionCard({ goal, campaign }: { goal: Goal; campaign: Campaign }) {
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  const [runs, setRuns] = useState<TrainingActivity[] | null>(null)
  useEffect(() => {
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport: effortSport(goal.sport) })}`)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [goal.sport])
  useEffect(() => {
    api
      .get<TrainingOverview>('/training')
      .then((t) => setRuns(t.activities))
      .catch(() => setRuns([]))
  }, [])
  const methods = useMemo(() => (efforts && runs ? methodAvailability(goal, runs, efforts) : []), [efforts, runs, goal])
  const method = usePredictionMethod(methods)
  const tanda = useTandaEffect()
  const points = useMemo(
    () => (efforts && runs ? predictionTrend(goal, campaign, efforts, new Date(), runs, undefined, method, tanda) : []),
    [efforts, runs, goal, campaign, method, tanda],
  )
  const chart = useMemo(() => predictionChart(points, goal.target_seconds), [points, goal.target_seconds])
  if (!efforts || !runs) return null
  const latest = points[points.length - 1]
  const volume = latest ? volumeText(latest) : null
  return (
    <ChartCard
      controls={<MethodPicker methods={methods} value={method} />}
      caption={
        latest ? (
          <>
            {predictionText(goal, latest.seconds)}
            {latest.source ? (
              <>
                , from <Link to={`/activity/${latest.source.activity_id}`}>{latest.source.activity_name}</Link> on {formatDate(latest.source.date)} (
                {formatDuration(latest.source.duration_seconds)}){volume && <>, running {volume}</>}
              </>
            ) : (
              <>, from {Math.round((latest.weeklyMeters ?? 0) / 1000)} km a week and your training pace of the last 8 weeks</>
            )}
            . Each week as it was predicted then; a guide, not a promise.
          </>
        ) : (
          'Not enough to predict a finish time with this method yet.'
        )
      }
    >
      {points.length > 0 && <Plot data={chart[0]} layout={chart[1]} style={{ height: 320 }} />}
    </ChartCard>
  )
}

/** Races in the campaign that are not a goal yet, to add as B goals. */
export function TuneUpRaces({ races, campaignId, onAdded }: { races: CampaignActivity[]; campaignId: number; onAdded: () => void }) {
  const notify = useNotify()
  if (!races.length) return null
  const add = async (race: CampaignActivity) => {
    try {
      await api.post('/goals', tuneUpGoal(race, campaignId))
      notify(`${race.name} is a B goal of this campaign now`, 'success')
      onAdded()
    } catch (error) {
      notify(`Failed to add: ${(error as Error).message}`, 'error')
    }
  }
  return (
    <div className="card w-full gap-2">
      <div className="row items-center gap-2">
        <Icon name="flag" size={20} className="text-primary" />
        <span className="card-title">Tune-up races</span>
      </div>
      <div className="text-caption text-grey-6">
        Races you ran in this campaign. Add them as B goals to keep their result with the campaign.
      </div>
      {races.map((race) => (
        <div key={race.id} className="row items-center no-wrap gap-3 w-full campaign-activity">
          <SportIcon sport={activitySport(race)} size={22} />
          <Link to={`/activity/${race.id}`} className="column gap-0 min-w-0 flex-1 card-link">
            <span className="text-weight-medium ellipsis">{race.name}</span>
            <span className="text-caption text-grey-6">
              {formatDate(race.date)}
              {race.distance_meters ? ` · ${formatDistance(race.distance_meters, race.sport)}` : ''} · {formatDuration(race.duration_seconds)}
            </span>
          </Link>
          <Button size="small" startIcon={<Icon name="add" size={18} />} onClick={() => add(race)}>
            B goal
          </Button>
        </div>
      ))}
    </div>
  )
}

/** This campaign's weeks against another's, lined up by weeks to race day. */
export function CompareCampaigns({ campaign, weeks, campaigns }: { campaign: Campaign; weeks: CampaignWeek[]; campaigns: Campaign[] }) {
  const others = campaigns.filter((c) => c.id !== campaign.id)
  const [otherId, setOtherId] = useState<string>('')
  const [other, setOther] = useState<CampaignDetail | null>(null)
  // The latest finished campaign by default
  const chosen = otherId || String([...others].reverse().find((c) => c.end_date < campaign.start_date)?.id ?? others[others.length - 1]?.id ?? '')
  useEffect(() => {
    if (!chosen) return
    let current = true
    api
      .get<CampaignDetail>(`/campaigns/${chosen}`)
      .then((detail) => current && setOther(detail))
      .catch(() => current && setOther(null))
    return () => {
      current = false
    }
  }, [chosen])
  const otherWeeks = useMemo(() => (other ? campaignWeeks(other, other.activities) : []), [other])
  const chart = useMemo(
    () => campaignCompareChart([{ name: campaign.name, weeks }, ...(other ? [{ name: other.name, weeks: otherWeeks }] : [])]),
    [campaign.name, weeks, other, otherWeeks],
  )
  if (!others.length) return null
  const point = currentOffset(weeks)
  const mine = campaignTotals(weeks)
  const theirs = other ? campaignTotals(otherWeeks, point) : null
  const hours = (s: number) => `${(s / 3600).toFixed(1)} h`
  return (
    <ChartCard
      controls={
        <TextField select size="small" label="Compare with" value={chosen} onChange={(e) => setOtherId(e.target.value)} sx={{ minWidth: 240 }}>
          {others.map((c) => (
            <MenuItem key={c.id} value={String(c.id)}>
              {c.name}
            </MenuItem>
          ))}
        </TextField>
      }
      caption={
        point !== undefined
          ? `Totals of ${other?.name ?? 'the other campaign'} up to the same week before race day (${-point === 0 ? 'race week' : `${-point} weeks out`}).`
          : 'Both campaigns in full.'
      }
    >
      {other && theirs && (
        <div className="stat-grid q-mb-sm">
          <Stat label="Time" value={`${hours(mine.seconds)} vs ${hours(theirs.seconds)}`} />
          <Stat label="Distance" value={`${formatDistance(mine.meters)} vs ${formatDistance(theirs.meters)}`} />
          <Stat label="Biggest week" value={`${mine.biggestWeek.toFixed(1)} vs ${theirs.biggestWeek.toFixed(1)} h`} />
          <Stat label="Average week" value={`${mine.averageWeek.toFixed(1)} vs ${theirs.averageWeek.toFixed(1)} h`} />
        </div>
      )}
      <Plot data={chart[0]} layout={chart[1]} style={{ height: 340 }} />
    </ChartCard>
  )
}

/** The splits to reach a goal's target: even, or a negative split. */
export function PaceBandDialog({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const [strategy, setStrategy] = useState<SplitStrategy>('even')
  const rows = useMemo(() => (goal ? splitTable(goal, strategy) : []), [goal, strategy])
  const half = goal ? halves(goal, strategy) : null
  return (
    <Dialog open={!!goal} onClose={onClose} maxWidth={false}>
      <DialogContent className="column gap-3" sx={{ p: 2, width: 'min(520px, calc(100vw - 32px))' }}>
        <div className="row items-center justify-between w-full gap-2">
          <div className="text-h6">Pace band · {goal?.name}</div>
          <Toggle<SplitStrategy>
            label="Pacing"
            value={strategy}
            onChange={setStrategy}
            options={[
              ['even', 'Even'],
              ['negative', 'Negative split'],
            ]}
          />
        </div>
        {goal?.target_seconds && half && (
          <div className="text-caption text-grey-6">
            {formatDuration(goal.target_seconds)} in total: first half {formatDuration(Math.round(half[0]))}, second half{' '}
            {formatDuration(Math.round(half[1]))}.
            {strategy === 'negative' && ' Start about 2% slower than the average pace and finish about 2% faster.'}
          </div>
        )}
        <div className="pace-band">
          <table className="w-full">
            <thead>
              <tr>
                <th>At</th>
                <th>Split</th>
                <th>Pace</th>
                <th>Clock</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.at}>
                  <td>{r.label}</td>
                  <td>{formatDuration(Math.round(r.split))}</td>
                  <td>{r.pace}</td>
                  <td className="text-weight-bold">{formatDuration(Math.round(r.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row justify-end gap-2 w-full">
          <Button variant="contained" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
