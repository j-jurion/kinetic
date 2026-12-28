// The extras of a campaign screen: its phases, the predicted finish time, tune-up races,
// comparing with another campaign, and a goal's pace band. The same as
// web/src/components/goals/CampaignExtras.tsx.
import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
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
import type { BestEffortRow, Campaign, CampaignActivity, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { ChartCard } from '../ChartCard'
import { SportIcon } from '../Icon'
import { MethodPicker, usePredictionMethod, useTandaEffect } from '../MethodPicker'
import { methodAvailability } from '@kinetic/shared/goals/predictionMethods'
import { useNotify } from '../Notify'
import { Button, Caption, Card, FormSheet, Select, Stat, StatGrid, T, Toggle, useColors } from '../ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'

/**
 * The campaign's progress bar, split into its phases: each in its colour, filled up to today,
 * with the current phase marked and what it is for.
 */
export function PhaseProgress({ phases, totalWeeks }: { phases: CampaignPhase[]; totalWeeks: number }) {
  const c = useColors()
  const current = phaseOn(phases)
  const now = new Date()
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: 'row', gap: 3 }} accessibilityRole="list" accessibilityLabel="Campaign phases">
        {phases.map((p) => {
          const weeks = p.lastWeek - p.firstWeek + 1
          const done = phaseProgress(p, now)
          const on = current?.name === p.name
          const color = PHASE_COLORS[p.name]
          return (
            <View
              key={p.name}
              accessible
              accessibilityLabel={`${p.name}, weeks ${p.firstWeek} to ${p.lastWeek}${on ? ', now' : done === 1 ? ', done' : ''}`}
              style={{ flexGrow: weeks, flexBasis: 0, minWidth: 0, gap: 3 }}
            >
              <View style={{ height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: `${color}38` }}>
                <View style={{ height: 8, width: `${done * 100}%`, backgroundColor: color }} />
              </View>
              <T style={{ fontSize: 12, fontWeight: on ? '800' : '600', color: on ? color : c.muted }} numberOfLines={1}>{p.name}</T>
              <T muted style={{ fontSize: 11 }} numberOfLines={1}>{weeks === 1 ? `Wk ${p.firstWeek}` : `Wk ${p.firstWeek}–${p.lastWeek}`}</T>
            </View>
          )
        })}
      </View>
      <Caption>
        {current ? PHASE_ADVICE[current.name] : `${totalWeeks} weeks, from base building to a taper before race day.`} Phases follow from the
        campaign&apos;s length and how long the main goal&apos;s race takes.
      </Caption>
    </View>
  )
}

/** The main goal's predicted finish time over the campaign, by the picked method. */
export function PredictionCard({ goal, campaign }: { goal: Goal; campaign: Campaign }) {
  const { data: efforts, error } = useApi<BestEffortRow[]>(`/best-efforts?sport=${encodeURIComponent(effortSport(goal.sport))}`)
  const { data: training } = useApi<TrainingOverview>('/training')
  const methods = useMemo(() => (efforts && training ? methodAvailability(goal, training.activities, efforts) : []), [efforts, training, goal])
  const method = usePredictionMethod(methods)
  const tanda = useTandaEffect()
  const points = useMemo(
    () => (efforts && training ? predictionTrend(goal, campaign, efforts, new Date(), training.activities, undefined, method, tanda) : []),
    [efforts, training, goal, campaign, method, tanda],
  )
  const chart = useMemo(() => (points.length ? predictionChart(points, goal.target_seconds) : null), [points, goal.target_seconds])
  if (!efforts || !training || error) return null
  const latest = points[points.length - 1]
  const volume = latest ? volumeText(latest) : null
  const from = !latest
    ? ''
    : latest.source
      ? `, from ${latest.source.activity_name} on ${formatDate(latest.source.date)} (${formatDuration(latest.source.duration_seconds)})${volume ? `, running ${volume}` : ''}`
      : `, from ${Math.round((latest.weeklyMeters ?? 0) / 1000)} km a week and your training pace of the last 8 weeks`
  return (
    <ChartCard
      chart={chart}
      controls={<MethodPicker methods={methods} value={method} />}
      caption={
        latest
          ? `${predictionText(goal, latest.seconds)}${from}. Each week as it was predicted then; a guide, not a promise.`
          : 'Not enough to predict a finish time with this method yet.'
      }
    />
  )
}

/** Races in the campaign that are not a goal yet, to add as B goals. */
export function TuneUpRaces({ races, campaignId, onAdded }: { races: CampaignActivity[]; campaignId: number; onAdded: () => void }) {
  const notify = useNotify()
  const c = useColors()
  if (!races.length) return null
  const add = async (race: CampaignActivity) => {
    try {
      await api.post('/goals', tuneUpGoal(race, campaignId))
      notify(`${race.name} is a B goal of this campaign now`, 'success')
      onAdded()
    } catch (e) {
      notify(`Failed to add: ${(e as Error).message}`, 'error')
    }
  }
  return (
    <Card style={{ gap: 4 }}>
      <T style={{ fontWeight: '700' }}>Tune-up races</T>
      <Caption>Races you ran in this campaign. Add them as B goals to keep their result with the campaign.</Caption>
      {races.map((race) => (
        <View key={race.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderColor: c.cardBorder }}>
          <SportIcon sport={activitySport(race)} size={22} />
          <Pressable
            style={{ flex: 1 }}
            onPress={() => router.push(`/activity/${race.id}`)}
            accessibilityRole="link"
            accessibilityLabel={`${race.name}, ${formatDate(race.date)}`}
          >
            <T style={{ fontWeight: '600' }} numberOfLines={1}>{race.name}</T>
            <Caption>
              {formatDate(race.date)}
              {race.distance_meters ? ` · ${formatDistance(race.distance_meters, race.sport)}` : ''} · {formatDuration(race.duration_seconds)}
            </Caption>
          </Pressable>
          <Button title="B goal" icon="add" variant="text" onPress={() => add(race)} />
        </View>
      ))}
    </Card>
  )
}

/** This campaign's weeks against another's, lined up by weeks to race day. */
export function CompareCampaigns({ campaign, weeks, campaigns }: { campaign: Campaign; weeks: CampaignWeek[]; campaigns: Campaign[] }) {
  const others = campaigns.filter((x) => x.id !== campaign.id)
  const [otherId, setOtherId] = useState<string>('')
  // The latest finished campaign by default
  const chosen = otherId || String([...others].reverse().find((x) => x.end_date < campaign.start_date)?.id ?? others[others.length - 1]?.id ?? '')
  const { data: other } = useApi<CampaignDetail>(chosen ? `/campaigns/${chosen}` : null)
  const shown = other && String(other.id) === chosen ? other : null
  const otherWeeks = useMemo(() => (shown ? campaignWeeks(shown, shown.activities) : []), [shown])
  const chart = useMemo(
    () => campaignCompareChart([{ name: campaign.name, weeks }, ...(shown ? [{ name: shown.name, weeks: otherWeeks }] : [])]),
    [campaign.name, weeks, shown, otherWeeks],
  )
  if (!others.length) return null
  const point = currentOffset(weeks)
  const mine = campaignTotals(weeks)
  const theirs = shown ? campaignTotals(otherWeeks, point) : null
  const hours = (s: number) => `${(s / 3600).toFixed(1)} h`
  return (
    <ChartCard
      chart={chart}
      height={300}
      controls={
        <Select
          label="Compare with"
          value={chosen || undefined}
          options={others.map((x): [string, string] => [String(x.id), x.name])}
          onChange={setOtherId}
        />
      }
      caption={
        point !== undefined
          ? `Totals of ${shown?.name ?? 'the other campaign'} up to the same week before race day (${point === 0 ? 'race week' : `${-point} weeks out`}).`
          : 'Both campaigns in full.'
      }
    >
      {shown && theirs && (
        <StatGrid>
          <Stat label="Time" value={`${hours(mine.seconds)} vs ${hours(theirs.seconds)}`} />
          <Stat label="Distance" value={`${formatDistance(mine.meters)} vs ${formatDistance(theirs.meters)}`} />
          <Stat label="Biggest week" value={`${mine.biggestWeek.toFixed(1)} vs ${theirs.biggestWeek.toFixed(1)} h`} />
          <Stat label="Average week" value={`${mine.averageWeek.toFixed(1)} vs ${theirs.averageWeek.toFixed(1)} h`} />
        </StatGrid>
      )}
    </ChartCard>
  )
}

/** The splits to reach a goal's target: even, or a negative split. */
export function PaceBandSheet({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const c = useColors()
  const [strategy, setStrategy] = useState<SplitStrategy>('even')
  const rows = useMemo(() => (goal ? splitTable(goal, strategy) : []), [goal, strategy])
  const half = goal ? halves(goal, strategy) : null
  const cell = { flex: 1, fontVariant: ['tabular-nums' as const] }
  return (
    <FormSheet visible={!!goal} title={`Pace band · ${goal?.name ?? ''}`} onClose={onClose}>
      <Toggle<SplitStrategy>
        value={strategy}
        onChange={setStrategy}
        options={[
          ['even', 'Even'],
          ['negative', 'Negative split'],
        ]}
      />
      {!!goal?.target_seconds && half && (
        <Caption>
          {formatDuration(goal.target_seconds)} in total: first half {formatDuration(Math.round(half[0]))}, second half{' '}
          {formatDuration(Math.round(half[1]))}.
          {strategy === 'negative' ? ' Start about 2% slower than the average pace and finish about 2% faster.' : ''}
        </Caption>
      )}
      <Card style={{ gap: 0 }}>
        <View style={{ flexDirection: 'row', paddingVertical: 6 }}>
          {['At', 'Split', 'Pace', 'Clock'].map((h) => (
            <T key={h} muted style={{ flex: 1, fontSize: 12, fontWeight: '700' }}>{h}</T>
          ))}
        </View>
        {rows.map((r) => (
          <View
            key={r.at}
            accessible
            accessibilityLabel={`At ${r.label}: split ${formatDuration(Math.round(r.split))}, ${r.pace}, clock ${formatDuration(Math.round(r.total))}`}
            style={{ flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1, borderColor: c.cardBorder }}
          >
            <T style={cell}>{r.label}</T>
            <T style={cell}>{formatDuration(Math.round(r.split))}</T>
            <T style={cell}>{r.pace}</T>
            <T style={[cell, { fontWeight: '700' }]}>{formatDuration(Math.round(r.total))}</T>
          </View>
        ))}
      </Card>
    </FormSheet>
  )
}
