// A campaign: its progress, this week's suggested sessions, goals, weekly volume, fitness and its activities by week, each of
// which can be left out. The same sections as the web page (web/src/pages/Campaign.tsx).
import { useMemo, useState } from 'react'
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router'
import { Pressable, View } from 'react-native'
import { formatDate, formatDistance, formatDuration, parseDate } from '@kinetic/shared/format'
import { campaignPeriod, campaignStateText, campaignWeeks, countdownText, daysUntil, goalsLoadError, goalSummary, mainGoal } from '@kinetic/shared/goals'
import type { CampaignWeek } from '@kinetic/shared/goals'
import { activitiesByDay, addDays, fitnessSeries, formBand, startOfDay } from '@kinetic/shared/training'
import { campaignVolumeChart, withPhaseBands } from '@kinetic/shared/charts/campaigns'
import { campaignPhases, canPredict, phaseOn, tuneUpRaces } from '@kinetic/shared/campaignTools'
import type { CampaignPhase } from '@kinetic/shared/campaignTools'
import { fitnessChart } from '@kinetic/shared/charts/training'
import type { Campaign, CampaignActivity, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/types'
import { ChartCard } from '../../components/ChartCard'
import { Icon, SportIcon } from '../../components/Icon'
import { useNotify } from '../../components/Notify'
import { GoalCard } from '../../components/goals/GoalCard'
import { SuggestedWeekSection } from '../../components/goals/SuggestedWeek'
import { SchemesSection } from '../../components/goals/Schemes'
import { CampaignSheet, GoalSheet, confirmRemove } from '../../components/goals/GoalSheets'
import { CompareCampaigns, PaceBandSheet, PhaseProgress, PredictionCard, TuneUpRaces } from '../../components/goals/CampaignExtras'
import { Button, Caption, Card, Empty, IconButton, Loading, PageHeader, Screen, SectionHeading, Stat, StatGrid, T, useColors } from '../../components/ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'
import { useGoalFriends } from '../../lib/goalFriends'

/** Days around a race goal's date in which its race may be picked by hand. */
const PICK_DAYS = 3

function ActivityWeeks({ weeks, activities, onToggle }: { weeks: CampaignWeek[]; activities: CampaignActivity[]; onToggle: (a: CampaignActivity) => void }) {
  const c = useColors()
  const byWeek = weeks
    .map((w) => ({
      week: w,
      items: activities.filter((a) => {
        const d = parseDate(a.date)
        return d && d >= w.start && d < addDays(w.start, 7)
      }),
    }))
    .filter((w) => w.items.length)
    .reverse()
  if (!byWeek.length) return <Empty icon="directions_run">No activities in this campaign yet.</Empty>
  return (
    <>
      {byWeek.map(({ week, items }) => (
        <Card key={week.number} style={{ gap: 4 }}>
          <T style={{ fontWeight: '700' }}>
            Week {week.number} · {formatDate(week.start)} – {formatDate(addDays(week.start, 6))}
          </T>
          <Caption>
            {week.count} {week.count === 1 ? 'activity' : 'activities'} · {formatDuration(week.seconds)}
          </Caption>
          {[...items].reverse().map((a) => (
            <View
              key={a.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, borderTopWidth: 1, borderColor: c.cardBorder, opacity: a.excluded ? 0.5 : 1 }}
            >
              <SportIcon sport={a.sport} size={22} />
              <Pressable
                style={{ flex: 1 }}
                onPress={() => router.push(`/activity/${a.id}`)}
                accessibilityRole="link"
                accessibilityLabel={`${a.name}, ${formatDate(a.date)}${a.excluded ? ', not counted' : ''}`}
              >
                <T style={{ fontWeight: '600', textDecorationLine: a.excluded ? 'line-through' : 'none' }} numberOfLines={1}>{a.name}</T>
                <Caption>
                  {formatDate(a.date)}
                  {a.distance_meters ? ` · ${formatDistance(a.distance_meters, a.sport)}` : ''} · {formatDuration(a.duration_seconds)}
                  {a.kind === 'race' ? ' · Race' : ''}
                  {a.excluded ? ' · Not counted' : ''}
                </Caption>
              </Pressable>
              <IconButton
                icon={a.excluded ? 'add_circle_outline' : 'remove_circle_outline'}
                size={20}
                onPress={() => onToggle(a)}
                label={a.excluded ? `Count ${a.name} in this campaign again` : `Leave ${a.name} out of this campaign`}
              />
            </View>
          ))}
        </Card>
      ))}
    </>
  )
}

/** Fitness and form over the campaign. */
function CampaignFitness({ campaign, phases }: { campaign: Campaign; phases: CampaignPhase[] }) {
  const { data: overview } = useApi<TrainingOverview>('/training')
  const view = useMemo(() => {
    if (!overview) return null
    const start = startOfDay(parseDate(campaign.start_date)!)
    const end = addDays(startOfDay(parseDate(campaign.end_date)!), 1)
    const days = fitnessSeries(overview.activities).filter((d) => d.date >= start && d.date < end)
    if (!days.length) return null
    return { first: days[0], last: days[days.length - 1], chart: withPhaseBands(fitnessChart(days, activitiesByDay(overview.activities)), phases, { labels: false }) }
  }, [overview, campaign.start_date, campaign.end_date, phases])
  if (!view) return null
  return (
    <ChartCard
      chart={view.chart}
      height={360}
      caption="Fitness is your 6-week training load, fatigue your last week's; form is the difference. A rising fitness line is the campaign working; aim to be fresh on race day."
    >
      <StatGrid>
        <Stat label="Fitness at start" value={Math.round(view.first.ctl)} />
        <Stat label="Fitness now" value={Math.round(view.last.ctl)} color="#f97316" />
        <Stat label={`Form · ${formBand(view.last.tsb)}`} value={`${view.last.tsb >= 0 ? '+' : ''}${Math.round(view.last.tsb)}`} />
      </StatGrid>
    </ChartCard>
  )
}

/** A campaign on its own: shown as its main goal's screen when it has one. */
export default function CampaignScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <CampaignView id={Number(id)} />
}

/**
 * A campaign's screen. With `goalId` it is that goal's screen: the goal in front, its campaign
 * below. Without, a campaign with a main goal moves to that goal's screen.
 */
export function CampaignView({ id, goalId, onChanged }: { id: number; goalId?: number; onChanged?: () => void }) {
  const notify = useNotify()
  const c = useColors()
  const { data: campaign, error, reload } = useApi<CampaignDetail>(`/campaigns/${id}`)
  const goals = useApi<Goal[]>('/goals')
  const campaigns = useApi<Campaign[]>('/campaigns')
  const [editing, setEditing] = useState(false)
  const [editingGoal, setEditingGoal] = useState<Goal | null | undefined>(undefined)
  const [paceBand, setPaceBand] = useState<Goal | null>(null)
  const friends = useGoalFriends()

  const weeks = useMemo(() => (campaign ? campaignWeeks(campaign, campaign.activities) : []), [campaign])
  const phases = useMemo(() => (campaign ? campaignPhases(campaign, mainGoal(campaign.goals)) : []), [campaign])
  const volume = useMemo(() => withPhaseBands(campaignVolumeChart(weeks), phases), [weeks, phases])

  const reloadAll = () => {
    reload()
    goals.reload()
    campaigns.reload()
    onChanged?.()
  }

  if (error && !campaign) {
    return (
      <Screen onRefresh={reload}>
        {/* The campaign's own 404 says so; any other 404 is a server without campaigns */}
        <Empty icon="route">
          {error.message === 'Campaign not found' ? 'This campaign does not exist (any more).' : goalsLoadError(error as Error & { status?: number })}
        </Empty>
      </Screen>
    )
  }
  if (!campaign) return <Loading />
  const main = mainGoal(campaign.goals)
  if (goalId === undefined && main) return <Redirect href={`/goal/${main.id}`} />
  const focus = goalId !== undefined ? (campaign.goals.find((g) => g.id === goalId) ?? null) : null
  const others = focus ? campaign.goals.filter((g) => g.id !== focus.id) : campaign.goals

  const period = campaignPeriod(campaign)
  const counted = campaign.activities.filter((a) => !a.excluded)
  const weeksSoFar = Math.max(1, Math.min(period.totalWeeks, Math.ceil(Math.max(1, period.elapsedDays) / 7)))
  const phase = period.state === 'active' ? phaseOn(phases) : null
  const tuneUps = tuneUpRaces(campaign.activities, campaign.goals)
  const countdown = main?.date && period.state !== 'finished' ? `${main.name} ${countdownText(daysUntil(main.date)).toLowerCase()}` : null

  const run = async (action: Promise<unknown>, failed: string) => {
    try {
      await action
      reloadAll()
    } catch (e) {
      notify(`${failed}: ${(e as Error).message}`, 'error')
    }
  }
  const toggle = (a: CampaignActivity) =>
    run(
      a.excluded ? api.delete(`/campaigns/${campaign.id}/exclusions/${a.id}`) : api.put(`/campaigns/${campaign.id}/exclusions/${a.id}`),
      'Failed to change the campaign',
    )
  const raceChoices = (g: Goal) =>
    g.date
      ? campaign.activities.filter((a) => {
          const d = parseDate(a.date)
          return d && Math.abs(daysUntil(g.date!, d)) <= PICK_DAYS
        })
      : []
  const removeCampaign = () =>
    confirmRemove(`Delete '${campaign.name}'?`, 'Its goals and activities stay; only the campaign goes.', async () => {
      try {
        await api.delete(`/campaigns/${campaign.id}`)
        if (focus && onChanged) onChanged()
        else router.back()
      } catch (e) {
        notify(`Failed to delete: ${(e as Error).message}`, 'error')
      }
    })
  const removeGoal = (g: Goal) =>
    confirmRemove(`Delete '${g.name}'?`, 'Its race stays marked as a race.', () =>
      g.id === focus?.id
        ? api.delete(`/goals/${g.id}`).then(() => router.back(), (e: Error) => notify(`Failed to delete: ${e.message}`, 'error'))
        : run(api.delete(`/goals/${g.id}`), 'Failed to delete'),
    )
  const goalCard = (g: Goal) => (
    <GoalCard
      key={g.id}
      goal={g}
      link={g.id !== focus?.id}
      onEdit={() => setEditingGoal(g)}
      onDelete={() => removeGoal(g)}
      raceChoices={raceChoices(g)}
      onLinkRace={(activityId) => run(api.put(`/goals/${g.id}/activity`, { activity_id: activityId }), 'Failed to link the race')}
      onUnlinkRace={() => run(api.delete(`/goals/${g.id}/activity`), 'Failed to unlink the race')}
      onPaceBand={() => setPaceBand(g)}
      friends={friends.get(g.id)}
    />
  )

  return (
    <Screen onRefresh={reloadAll}>
      <Stack.Screen
        options={{
          title: focus ? 'Goal' : campaign.name,
          headerRight: () => (
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon="edit" color={c.primaryText} onPress={() => setEditing(true)} label="Edit campaign" />
              <IconButton icon="delete_outline" color={c.negative} onPress={removeCampaign} label="Delete campaign" />
            </View>
          ),
        }}
      />
      {focus ? (
        <>
          <PageHeader kicker={`Goal · ${focus.kind === 'pr' ? 'Personal record' : 'Race'}`} title={focus.name} subtitle={goalSummary(focus) || undefined} />
          {goalCard(focus)}
          <SectionHeading
            icon="route"
            title={`Campaign · ${campaignStateText(period)}${phase ? ` · ${phase.name}` : ''}`}
            caption={`${campaign.name} · ${formatDate(campaign.start_date)} – ${formatDate(campaign.end_date)}${countdown ? ` · ${countdown}` : ''}`}
          />
        </>
      ) : (
        <PageHeader
          kicker={`Campaign · ${campaignStateText(period)}${phase ? ` · ${phase.name}` : ''}`}
          title={campaign.name}
          subtitle={`${formatDate(campaign.start_date)} – ${formatDate(campaign.end_date)}${countdown ? ` · ${countdown}` : ''}`}
        />
      )}

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T style={{ fontWeight: '700' }}>{campaignStateText(period)}</T>
          <Caption>
            {period.state === 'active'
              ? `${period.daysLeft} ${period.daysLeft === 1 ? 'day' : 'days'} to go`
              : period.state === 'upcoming'
                ? `${period.totalWeeks} weeks`
                : `${period.totalWeeks} weeks done`}
          </Caption>
        </View>
        {phases.length ? (
          <PhaseProgress phases={phases} totalWeeks={period.totalWeeks} />
        ) : (
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.soft }}>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.primary, width: `${period.fraction * 100}%` }} />
          </View>
        )}
        <StatGrid>
          <Stat label="Activities" value={campaign.activity_count} />
          <Stat label="Time" value={formatDuration(campaign.duration_seconds)} />
          <Stat label="Distance" value={formatDistance(campaign.distance_meters)} />
          <Stat label="Per week" value={formatDuration(campaign.duration_seconds / weeksSoFar)} />
        </StatGrid>
      </Card>
      {!!campaign.notes && (
        <Card>
          <T muted>{campaign.notes}</T>
        </Card>
      )}
      <SchemesSection campaign={campaign} onChanged={reloadAll} />
      <SuggestedWeekSection campaign={campaign} />

      <SectionHeading icon="flag" title={focus ? 'Other goals in this campaign' : 'Goals'} />
      {others.length ? others.map(goalCard) : !focus && <Empty icon="flag">This campaign has no goal yet.</Empty>}
      <Button title="Add a goal" icon="add" variant="text" onPress={() => setEditingGoal(null)} />
      <TuneUpRaces races={tuneUps} campaignId={campaign.id} onAdded={reloadAll} />
      {main && canPredict(main) && period.state !== 'upcoming' && (
        <>
          <SectionHeading icon="query_stats" title="Prediction" />
          <PredictionCard goal={main} campaign={campaign} />
        </>
      )}

      <SectionHeading icon="bar_chart" title="Training" />
      <ChartCard chart={volume} caption="Hours per week of the campaign, per discipline, with its phases behind them." />
      <CampaignFitness campaign={campaign} phases={phases} />
      <CompareCampaigns campaign={campaign} weeks={weeks} campaigns={campaigns.data ?? []} />

      <SectionHeading
        icon="list"
        title={`Activities (${counted.length}${counted.length !== campaign.activities.length ? ` of ${campaign.activities.length}` : ''})`}
        caption="Tap the minus to leave an activity out of the campaign's totals."
      />
      <ActivityWeeks weeks={weeks} activities={campaign.activities} onToggle={toggle} />

      <PaceBandSheet goal={paceBand} onClose={() => setPaceBand(null)} />
      <CampaignSheet visible={editing} campaign={campaign} goals={goals.data ?? []} onClose={() => setEditing(false)} onSaved={reloadAll} />
      <GoalSheet
        visible={editingGoal !== undefined}
        goal={editingGoal ?? null}
        campaigns={campaigns.data ?? []}
        campaignId={campaign.id}
        onClose={() => setEditingGoal(undefined)}
        onSaved={reloadAll}
      />
    </Screen>
  )
}
