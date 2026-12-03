// Goals and campaigns on other screens: chips on an activity and the next goal card, like
// web/src/components/goals/ActivityPlanChips.tsx and NextGoalCard.tsx.
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import { formatDuration } from '@kinetic/shared/format'
import {
  campaignPeriod,
  campaignStateText,
  campaignWeekText,
  countdownText,
  daysUntil,
  goalSummary,
  targetMargin,
  targetPace,
} from '@kinetic/shared/goals'
import type { ActivityPlan, Campaign, Goal } from '@kinetic/shared/types'
import { useApi } from '../../lib/useApi'
import { Icon } from '../Icon'
import { Caption, Card, T, useColors } from '../ui'
import { GoalIcon, statusColors } from './GoalCard'

const CAMPAIGN = { light: '#6d28d9', dark: '#c4b5fd', background: 'rgba(139, 92, 246, 0.13)' }

/** "Rotterdam Marathon · 2:30 under target": a goal and how this activity did on it. */
export function goalChipText(goal: Goal): string {
  const margin = targetMargin(goal)
  if (goal.kind === 'pr') return `${goal.name} · ${goal.status === 'achieved' ? 'reached' : 'best effort'}`
  if (margin === null) return goal.result_seconds ? `${goal.name} · ${formatDuration(goal.result_seconds)}` : goal.name
  if (Math.round(margin) === 0) return `${goal.name} · right on target`
  return `${goal.name} · ${formatDuration(Math.abs(Math.round(margin)))} ${margin < 0 ? 'under' : 'over'} target`
}

function Chip({ icon, text, color, backgroundColor, onPress, faded }: {
  icon: string
  text: string
  color: string
  backgroundColor: string
  onPress: () => void
  faded?: boolean
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={text}
      style={({ pressed }) => ({
        flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3,
        backgroundColor, opacity: pressed ? 0.7 : faded ? 0.6 : 1, maxWidth: '100%',
      })}
    >
      <Icon name={icon} size={13} color={color} />
      <T style={{ color, fontSize: 11, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>{text}</T>
    </Pressable>
  )
}

/** The goals an activity was the race or record of, and the campaigns it counts towards. */
export function ActivityPlanChips({ activityId }: { activityId: number }) {
  const c = useColors()
  const { data: plan } = useApi<ActivityPlan>(`/activities/${activityId}/plan`)
  if (!plan || (!plan.goals.length && !plan.campaigns.length)) return null
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {plan.goals.map((goal) => {
        const colors = statusColors(goal.status, c)
        return (
          <Chip
            key={`goal-${goal.id}`}
            icon={goal.kind === 'pr' ? 'emoji_events' : 'sports_score'}
            text={goalChipText(goal)}
            color={colors.color}
            backgroundColor={colors.backgroundColor}
            onPress={() => router.push(goal.campaign_id !== null ? `/campaigns/${goal.campaign_id}` : '/goals')}
          />
        )
      })}
      {plan.campaigns.map((campaign) => (
        <Chip
          key={`campaign-${campaign.id}`}
          icon="route"
          text={`${campaign.name} · ${campaign.excluded ? 'excluded' : campaignWeekText(campaign)}`}
          color={c.dark ? CAMPAIGN.dark : CAMPAIGN.light}
          backgroundColor={CAMPAIGN.background}
          faded={campaign.excluded}
          onPress={() => router.push(`/campaigns/${campaign.id}`)}
        />
      ))}
    </View>
  )
}

/** The goal you are working towards: countdown, target and how far its campaign has come. */
export function NextGoalCard({ goal, sooner, campaigns, prediction }: {
  goal: Goal
  sooner: Goal | null
  campaigns: Campaign[]
  /** Predicted finish time, e.g. "Predicted 3h 12m 30s, 2:30 under target". */
  prediction?: string | null
}) {
  const c = useColors()
  const campaign = campaigns.find((cp) => cp.id === goal.campaign_id) ?? null
  const period = campaign ? campaignPeriod(campaign) : null
  const days = goal.date ? daysUntil(goal.date) : null
  const pace = targetPace(goal)
  const summary = goalSummary(goal)
  return (
    <Card
      onPress={() => router.push(campaign ? `/campaigns/${campaign.id}` : '/goals')}
      label={`Next goal: ${goal.name}${days !== null ? `, ${countdownText(days)}` : ''}`}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <GoalIcon goal={goal} size={24} />
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700', fontSize: 16 }}>{goal.name}</T>
          {!!summary && <Caption>{summary}</Caption>}
          {goal.target_seconds !== null && (
            <Caption>
              Target {formatDuration(goal.target_seconds)}
              {pace ? ` · ${pace}` : ''}
            </Caption>
          )}
        </View>
        {days !== null && (
          <View style={{ alignItems: 'flex-end' }}>
            <T style={{ fontSize: 26, fontWeight: '800' }}>{days < 14 ? days : Math.floor(days / 7)}</T>
            <Caption>{days < 14 ? (days === 1 ? 'day to go' : 'days to go') : 'weeks to go'}</Caption>
          </View>
        )}
      </View>
      {campaign && period && (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <T style={{ fontSize: 12, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>{campaign.name}</T>
            <Caption>{campaignStateText(period)}</Caption>
          </View>
          {period.state === 'active' && (
            <View style={{ height: 6, borderRadius: 3, backgroundColor: c.soft }}>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: c.primary, width: `${period.fraction * 100}%` }} />
            </View>
          )}
        </View>
      )}
      {!!prediction && <Caption>{prediction}, from your best effort of the last 12 weeks.</Caption>}
      {sooner?.date && <Caption>First up: {sooner.name}, {countdownText(daysUntil(sooner.date)).toLowerCase()}.</Caption>}
    </Card>
  )
}
