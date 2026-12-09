// The Goals page: the campaigns timeline, the goals ahead, the campaigns and what is behind
// you. The same sections as the web page (web/src/pages/Goals.tsx).
import { useState } from 'react'
import { router } from 'expo-router'
import { View } from 'react-native'
import { formatDate, formatDuration } from '@kinetic/shared/format'
import { campaignPeriod, campaignStateText, goalsLoadError, mainGoal } from '@kinetic/shared/goals'
import type { TimelineRange } from '@kinetic/shared/goals'
import type { Campaign, Goal } from '@kinetic/shared/types'
import { Icon } from '../components/Icon'
import { useNotify } from '../components/Notify'
import { CampaignTimeline } from '../components/goals/CampaignTimeline'
import { GoalCard, GoalIcon } from '../components/goals/GoalCard'
import { CampaignSheet, GoalSheet, confirmRemove } from '../components/goals/GoalSheets'
import { PaceBandSheet } from '../components/goals/CampaignExtras'
import { Button, Caption, Card, CardTitle, Empty, Loading, PageHeader, Screen, SectionHeading, T, Toggle, useColors } from '../components/ui'
import { api } from '../lib/api'
import { useApi } from '../lib/useApi'
import { useGoalFriends } from '../lib/goalFriends'

/** A campaign as a row: its main goal, period, totals and progress. */
export function CampaignRow({ campaign }: { campaign: Campaign }) {
  const c = useColors()
  const period = campaignPeriod(campaign)
  const main = mainGoal(campaign.goals)
  return (
    <Card onPress={() => router.push(main ? `/goal/${main.id}` : `/campaigns/${campaign.id}`)} label={`${campaign.name}, ${campaignStateText(period)}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {main ? <GoalIcon goal={main} /> : <Icon name="route" color={c.muted} />}
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }} numberOfLines={1}>{campaign.name}</T>
          <Caption>
            {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)} · {campaignStateText(period)}
          </Caption>
          <Caption>
            {campaign.activity_count} activities · {formatDuration(campaign.duration_seconds)}
          </Caption>
        </View>
        <Icon name="chevron_right" color={c.muted} />
      </View>
      {period.state === 'active' && (
        <View style={{ height: 6, borderRadius: 3, backgroundColor: c.soft }}>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: c.primary, width: `${period.fraction * 100}%` }} />
        </View>
      )}
    </Card>
  )
}

export default function GoalsScreen() {
  const notify = useNotify()
  const goals = useApi<Goal[]>('/goals')
  const campaigns = useApi<Campaign[]>('/campaigns')
  const [range, setRange] = useState<TimelineRange>('all')
  const [editingGoal, setEditingGoal] = useState<Goal | null | undefined>(undefined)
  const [campaignFor, setCampaignFor] = useState<Goal | null | undefined>(undefined)
  const [paceBand, setPaceBand] = useState<Goal | null>(null)
  const friends = useGoalFriends()

  const reload = () => {
    goals.reload()
    campaigns.reload()
  }
  const error = goals.error ?? campaigns.error
  if (error && (!goals.data || !campaigns.data)) {
    return (
      <Screen onRefresh={reload}>
        <Empty icon="cloud_off">{goalsLoadError(error as Error & { status?: number })}</Empty>
        <Button title="Try again" icon="refresh" variant="outlined" onPress={reload} />
      </Screen>
    )
  }
  if (!goals.data || !campaigns.data) return <Loading />

  const allGoals = goals.data
  const allCampaigns = campaigns.data
  const open = allGoals.filter((g) => g.status === 'upcoming' || g.status === 'awaiting')
  const past = allGoals.filter((g) => !open.includes(g)).reverse()
  const current = allCampaigns.filter((cp) => campaignPeriod(cp).state !== 'finished')
  const finished = allCampaigns.filter((cp) => campaignPeriod(cp).state === 'finished').reverse()

  const remove = (g: Goal) =>
    confirmRemove(`Delete '${g.name}'?`, 'Its race stays marked as a race, and its campaign stays.', async () => {
      try {
        await api.delete(`/goals/${g.id}`)
        reload()
      } catch (e) {
        notify(`Failed to delete: ${(e as Error).message}`, 'error')
      }
    })
  const goalCard = (g: Goal) => (
    <GoalCard
      key={g.id}
      goal={g}
      showCampaign
      link
      onEdit={() => setEditingGoal(g)}
      onDelete={() => remove(g)}
      onStartCampaign={() => setCampaignFor(g)}
      onPaceBand={() => setPaceBand(g)}
      friends={friends.get(g.id)}
    />
  )

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Plan" title="Goals" subtitle="The races and records you are training for, and the campaigns that get you there.">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="New goal" icon="add" onPress={() => setEditingGoal(null)} />
          <Button title="New campaign" icon="route" variant="outlined" onPress={() => setCampaignFor(null)} />
        </View>
      </PageHeader>

      {allGoals.length === 0 && allCampaigns.length === 0 ? (
        <Empty icon="sports_score">
          Set a goal — a race in a target time, or a personal record — then start a campaign towards it. Every activity in the
          campaign&apos;s period counts towards it, and the race is linked as soon as it is synced.
        </Empty>
      ) : (
        <>
          <Card>
            <CardTitle
              right={
                <Toggle<TimelineRange>
                  value={range}
                  onChange={setRange}
                  options={[
                    ['year', 'This year'],
                    ['all', 'All'],
                  ]}
                />
              }
            >
              Timeline
            </CardTitle>
            <CampaignTimeline campaigns={allCampaigns} goals={allGoals} range={range} />
          </Card>

          <SectionHeading icon="flag" title="Up next" />
          {open.length ? open.map(goalCard) : <Empty icon="flag">No goals ahead. What is next?</Empty>}

          {current.length > 0 && (
            <>
              <SectionHeading icon="route" title="Campaigns" />
              {current.map((cp) => (
                <CampaignRow key={cp.id} campaign={cp} />
              ))}
            </>
          )}

          {(past.length > 0 || finished.length > 0) && (
            <>
              <SectionHeading icon="history" title="Behind you" />
              {past.map(goalCard)}
              {finished.map((cp) => (
                <CampaignRow key={cp.id} campaign={cp} />
              ))}
            </>
          )}
        </>
      )}

      <PaceBandSheet goal={paceBand} onClose={() => setPaceBand(null)} />
      <GoalSheet
        visible={editingGoal !== undefined}
        goal={editingGoal ?? null}
        campaigns={allCampaigns}
        onClose={() => setEditingGoal(undefined)}
        onSaved={(saved) => {
          notify(editingGoal ? 'Goal saved' : `Goal set: ${saved.name}`, 'success')
          reload()
        }}
      />
      <CampaignSheet
        visible={campaignFor !== undefined}
        campaign={null}
        goals={allGoals}
        goal={campaignFor ?? null}
        onClose={() => setCampaignFor(undefined)}
        onSaved={(saved) => {
          notify(`Campaign started: ${saved.name}`, 'success')
          reload()
        }}
      />
    </Screen>
  )
}
