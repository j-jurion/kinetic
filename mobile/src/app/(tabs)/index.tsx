// The Dashboard, the app's home: this week against last week, the next goal and this week's
// sessions, fitness and form, recent activities, the year so far and the latest records. The
// same page as web/src/pages/Dashboard.tsx, from the same shared calculations.
import { useMemo, useState } from 'react'
import { router } from 'expo-router'
import type { Href } from 'expo-router'
import { Pressable, View } from 'react-native'
import { km } from '@kinetic/shared/activities/activityList'
import type { Totals } from '@kinetic/shared/activities/activityList'
import { qs } from '@kinetic/shared/core/api'
import { change, dashboardSince, dashboardSummary, greeting, latestRecords } from '@kinetic/shared/activities/dashboard'
import type { Period } from '@kinetic/shared/activities/dashboard'
import { distanceLabel, distanceSlug, filteredUrl, formatDate, formatDuration, sportLabel } from '@kinetic/shared/format/format'
import { formBand } from '@kinetic/shared/training/training'
import type { FormBand } from '@kinetic/shared/training/training'
import { TRAINING_CAPTIONS, signed, trainingView } from '@kinetic/shared/training/trainingPage'
import { nextGoals } from '@kinetic/shared/goals/goals'
import { canPredict, predictToday, predictionSummary } from '@kinetic/shared/goals/campaignTools'
import { methodFor } from '@kinetic/shared/goals/predictionMethods'
import { usePredictionChoice, useTandaEffect } from '../../components/MethodPicker'
import type { ActivityRow, BestEffortRow, Campaign, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { ActivityCard } from '../../components/ActivityCard'
import { ChartCard } from '../../components/ChartCard'
import { Icon, SportIcon } from '../../components/Icon'
import { MoreLink } from '../../components/NavList'
import { NextGoalCard } from '../../components/goals/PlanHooks'
import { DashboardWeek } from '../../components/goals/SuggestedWeek'
import { Button, Card, Empty, LoadFailed, Loading, PageHeader, Screen, SectionHeading, Stat, StatGrid, T, loadErrorText, useColors } from '../../components/ui'
import { useApi } from '../../lib/useApi'

const FORM_COLORS: Record<FormBand, string> = {
  Fresh: '#16a34a',
  Neutral: '#6b7280',
  Productive: '#f97316',
  Overreaching: '#c10015',
}

const FORM_ADVICE: Record<FormBand, string> = {
  Fresh: 'You are rested: a good moment for a hard session or a race.',
  Neutral: 'Fitness and fatigue are in balance.',
  Productive: 'You are building fitness. Keep recovery in mind.',
  Overreaching: 'Fatigue is high: plan some easy days to recover.',
}

/** "2h 23m": hours and minutes, without the seconds. */
function hoursMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  const h = Math.floor(minutes / 60)
  return h ? `${h.toLocaleString('en')}h ${minutes % 60}m` : `${minutes}m`
}

/** A total with its change against the previous period underneath. */
function CompareStat({ label, value, current, previous, unit }: {
  label: string
  value: string
  current: number
  previous: number
  /** How the previous period's value reads, e.g. "12 km last week". */
  unit: (n: number) => string
}) {
  const c = useColors()
  const pct = change(current, previous)
  const up = pct !== null && pct >= 0
  // Nothing to compare to (e.g. no activities logged back then): no comparison line
  const delta = previous > 0 ? `${pct !== null ? `${up ? '▲' : '▼'} ${Math.abs(Math.round(pct))}% · ` : ''}${unit(previous)}` : null
  return (
    <View
      style={{ borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10, flexGrow: 1, flexBasis: '45%', minWidth: 120, gap: 2, backgroundColor: c.soft }}
      accessible
      accessibilityLabel={`${label}, ${value}${delta ? `, ${pct !== null ? `${up ? 'up' : 'down'} ${Math.abs(Math.round(pct))}% from ` : ''}${unit(previous)}` : ''}`}
    >
      <T muted style={{ fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</T>
      <T style={{ fontSize: 18, fontWeight: '700' }}>{value}</T>
      {delta && (
        <T muted style={{ fontSize: 11 }}>
          {pct !== null && (
            <T style={{ fontSize: 11, fontWeight: '600', color: up ? c.positiveText : c.negative }}>
              {up ? '▲' : '▼'} {Math.abs(Math.round(pct))}%{' '}
            </T>
          )}
          {unit(previous)}
        </T>
      )}
    </View>
  )
}

function PeriodStats({ period, previousLabel }: { period: Period; previousLabel: string }) {
  const { current, previous }: { current: Totals; previous: Totals } = period
  return (
    <StatGrid>
      <CompareStat label="Activities" value={current.count.toLocaleString('en')} current={current.count} previous={previous.count} unit={(n) => `${n} ${previousLabel}`} />
      <CompareStat label="Distance" value={km(current.meters)} current={current.meters} previous={previous.meters} unit={(n) => `${km(n)} ${previousLabel}`} />
      <CompareStat
        label="Moving time"
        value={hoursMinutes(current.seconds)}
        current={current.seconds}
        previous={previous.seconds}
        unit={(n) => `${hoursMinutes(n)} ${previousLabel}`}
      />
      <CompareStat
        label="Climbing"
        value={`${Math.round(current.climb).toLocaleString('en')} m`}
        current={current.climb}
        previous={previous.climb}
        unit={(n) => `${Math.round(n).toLocaleString('en')} m ${previousLabel}`}
      />
    </StatGrid>
  )
}

function RecordRow({ effort, first }: { effort: BestEffortRow; first: boolean }) {
  const c = useColors()
  const sport = effort.sport === 'trail_running' ? 'running' : effort.sport
  const url = filteredUrl(`/best-efforts/${distanceSlug(effort.distance_meters)}`, effort.sport === 'trail_running' ? 'all_running' : sport)
  const title = `${distanceLabel(effort.distance_meters, sport)} · ${sportLabel(sport)}`
  return (
    <Pressable
      onPress={() => router.push(url as Href)}
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${formatDuration(effort.duration_seconds)}, ${effort.activity_name}, ${formatDate(effort.date)}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: first ? 0 : 1, borderColor: c.cardBorder }}
    >
      <SportIcon sport={effort.sport} size={20} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={{ fontWeight: '700' }} numberOfLines={1}>{title}</T>
        <T muted style={{ fontSize: 12 }} numberOfLines={1}>{effort.activity_name} · {formatDate(effort.date)}</T>
      </View>
      <T style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{formatDuration(effort.duration_seconds)}</T>
    </Pressable>
  )
}

export default function DashboardScreen() {
  // Only the activities the weekly and year-on-year numbers need, not the whole history
  const since = useMemo(() => dashboardSince(), [])
  const activities = useApi<ActivityRow[]>(`/activities${qs({ since })}`)
  const training = useApi<TrainingOverview>('/training')
  const efforts = useApi<BestEffortRow[]>('/best-efforts')
  // Goals are extra: a server without them (or a failed request) leaves the card out
  const goals = useApi<Goal[]>('/goals')
  const campaigns = useApi<Campaign[]>('/campaigns')
  // Pull to refresh remounts the week, which loads its own data
  const [version, setVersion] = useState(0)
  const reload = () => {
    setVersion((v) => v + 1)
    activities.reload()
    training.reload()
    efforts.reload()
    goals.reload()
    campaigns.reload()
  }

  const summary = useMemo(() => (activities.data ? dashboardSummary(activities.data) : null), [activities.data])
  const view = useMemo(() => (training.data ? trainingView(training.data, '3m') : null), [training.data])
  const records = useMemo(() => (efforts.data ? latestRecords(efforts.data) : null), [efforts.data])
  const band = view?.now ? formBand(view.now.tsb) : null
  const next = useMemo(() => (goals.data ? nextGoals(goals.data) : null), [goals.data])
  const main = next?.main ?? null
  // Waits for the training too, so the weekly distance is in it from the start
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const predicted = useMemo(() => {
    if (!main || !canPredict(main) || !efforts.data || !training.data) return null
    const method = methodFor(main, training.data.activities, efforts.data, choice)
    return predictToday(main, efforts.data, new Date(), training.data.activities, undefined, method, tanda)
  }, [main, efforts.data, training.data, choice, tanda])

  if (activities.error && !activities.data) return <LoadFailed message={loadErrorText('Your dashboard', activities.error)} onRetry={reload} />
  if (!activities.data) return <Loading />

  const today = new Date()
  const dateText = today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const hasActivities = activities.data.length > 0

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker={greeting(today)} title="Dashboard" subtitle={`${dateText}. Here is where your training stands.`} />

      {!hasActivities && (
        <>
          <Empty icon="directions_run">No activities yet. Sync with Garmin or Apple Health, or add one, to fill your dashboard.</Empty>
          <Button title="Sync" icon="sync" variant="outlined" onPress={() => router.push('/sync')} />
          <Button title="Add an activity" icon="add" onPress={() => router.push('/activities')} />
        </>
      )}

      {summary && hasActivities && (
        <>
          <SectionHeading icon="date_range" title="This week" />
          <PeriodStats period={summary.week} previousLabel="last week" />
        </>
      )}

      {main && campaigns.data && (
        <>
          <SectionHeading icon="sports_score" title="Next goal" right={<MoreLink label="Goals" to="/goals" />} />
          <NextGoalCard goal={main} sooner={next?.sooner ?? null} campaigns={campaigns.data} prediction={predicted ? predictionSummary(main, predicted) : null} />
        </>
      )}

      {campaigns.data && <DashboardWeek key={version} campaigns={campaigns.data} next={main} />}

      {view && (
        <>
          <SectionHeading icon="trending_up" title="Fitness & form" right={<MoreLink label="Training" to="/training" />} />
          <ChartCard chart={view.fitness} height={300} caption={band ? FORM_ADVICE[band] : TRAINING_CAPTIONS.fitness}>
            {view.now && band && (
              <StatGrid>
                <Stat label="Fitness" value={Math.round(view.now.ctl)} color={FORM_COLORS.Productive} />
                <Stat label="Fatigue" value={Math.round(view.now.atl)} />
                <Stat label={`Form · ${band}`} value={signed(view.now.tsb)} color={FORM_COLORS[band]} />
              </StatGrid>
            )}
          </ChartCard>
          <ChartCard chart={view.balance} height={300} caption={TRAINING_CAPTIONS.balance}>
            <StatGrid>
              <Stat label="Day streak" value={view.streaks.current} />
              <Stat label="Week streak" value={view.streaks.weekly} />
              <Stat label="Active days · 3 mo" value={view.streaks.active} />
            </StatGrid>
          </ChartCard>
        </>
      )}

      {summary && hasActivities && (
        <>
          <SectionHeading icon="history" title="Recent activities" right={<MoreLink label="All activities" to="/activities" />} />
          {summary.recent.map((a) => (
            <ActivityCard key={a.id} a={a} />
          ))}

          <SectionHeading icon="calendar_today" title={`${today.getFullYear()} so far`} right={<MoreLink label="Graphs" to="/graphs" />} />
          <PeriodStats period={summary.year} previousLabel={`by now in ${today.getFullYear() - 1}`} />
        </>
      )}

      {records && records.length > 0 && (
        <>
          <SectionHeading icon="emoji_events" title="Latest records" right={<MoreLink label="Best efforts" to="/best-efforts" />} />
          <Card style={{ paddingVertical: 4, gap: 0 }}>
            {records.map((effort, i) => (
              <RecordRow key={effort.id} effort={effort} first={i === 0} />
            ))}
          </Card>
        </>
      )}
    </Screen>
  )
}
