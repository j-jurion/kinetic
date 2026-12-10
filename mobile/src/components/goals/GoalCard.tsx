// A goal with its target, countdown or result: the mobile version of the web GoalCard
// (web/src/components/goals/GoalCard.tsx), with the same shared helpers.
import { router } from 'expo-router'
import { View } from 'react-native'
import { formatDate, sportColor } from '@kinetic/shared/format/format'
import {
  GOAL_STATUS_LABELS,
  countdownText,
  daysUntil,
  goalResultText,
  goalSummary,
  goalTargetText,
  namesText,
  recordAmountText,
  recordMargin,
  MINOR_GOAL_COLOR,
  PRIORITY_COLORS,
  signedDuration,
  targetMargin,
  targetPace,
} from '@kinetic/shared/goals/goals'
import type { Activity, Goal, GoalStatus } from '@kinetic/shared/core/types'
import type { Colors } from '../../lib/theme'
import { Icon } from '../Icon'
import { Button, Caption, Card, IconButton, Select, T, useColors } from '../ui'

const STATUS_ICONS: Record<GoalStatus, string> = {
  upcoming: 'schedule',
  awaiting: 'hourglass_top',
  achieved: 'check_circle',
  missed: 'cancel',
  done: 'flag',
}

/** Text and background colour of a goal status, like .goal-status in the web app. */
export function statusColors(status: GoalStatus, c: Colors): { color: string; backgroundColor: string } {
  switch (status) {
    case 'upcoming':
      return { color: c.primaryText, backgroundColor: c.primarySoft }
    case 'awaiting':
      return { color: c.dark ? '#fcd34d' : '#b45309', backgroundColor: 'rgba(245, 158, 11, 0.14)' }
    case 'achieved':
      return { color: c.positiveText, backgroundColor: 'rgba(34, 197, 94, 0.13)' }
    case 'missed':
      return { color: c.negative, backgroundColor: 'rgba(239, 68, 68, 0.12)' }
    default:
      return { color: c.muted, backgroundColor: c.soft }
  }
}

export function GoalStatusPill({ status }: { status: GoalStatus }) {
  const c = useColors()
  const colors = statusColors(status, c)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: colors.backgroundColor }}>
      <Icon name={STATUS_ICONS[status]} size={13} color={colors.color} />
      <T style={{ color: colors.color, fontSize: 11, fontWeight: '600' }}>{GOAL_STATUS_LABELS[status]}</T>
    </View>
  )
}

export function GoalIcon({ goal, size = 22 }: { goal: Pick<Goal, 'kind' | 'sport'>; size?: number }) {
  const color = sportColor(goal.sport, '#6b7280')
  return (
    <View style={{ width: size + 16, height: size + 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}1f` }}>
      <Icon name={goal.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={size} color={color} />
    </View>
  )
}

export function PriorityBadge({ priority }: { priority: Goal['priority'] }) {
  const c = useColors()
  const main = priority === 'A'
  return (
    <View
      accessible
      accessibilityLabel={`${priority} goal`}
      style={{
        width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center', borderWidth: 1,
        borderColor: main ? c.primary : PRIORITY_COLORS[priority as 'B' | 'C'], backgroundColor: main ? c.primarySoft : 'transparent',
      }}
    >
      <T style={{ fontSize: 11, fontWeight: '800', color: main ? c.primaryText : PRIORITY_COLORS[priority as 'B' | 'C'] }}>{priority}</T>
    </View>
  )
}

function Figure({ value, label, color }: { value: string; label: string; color?: string }) {
  const c = useColors()
  return (
    <View style={{ gap: 0 }}>
      <T style={{ fontSize: 18, fontWeight: '800', color: color ?? c.text }} numberOfLines={1}>
        {value}
      </T>
      <Caption>{label}</Caption>
    </View>
  )
}

interface Props {
  goal: Goal
  /** Show which campaign it is part of, with a link. */
  showCampaign?: boolean
  /** A tap on the card opens the goal's screen. */
  link?: boolean
  onEdit?: () => void
  onDelete?: () => void
  /** Offered for a goal without a campaign. */
  /** Takes a B or C goal out of its campaign. */
  onUnlink?: () => void
  /** Activities that could be the race of a race goal waiting for one. */
  raceChoices?: Activity[]
  onLinkRace?: (activityId: number) => void
  onUnlinkRace?: () => void
  /** Friends with the same race. */
  friends?: string[]
  /** Opens the pace band; offered when the goal has a distance and a target. */
  onPaceBand?: () => void
}

export function GoalCard({ goal, showCampaign, link, onEdit, onDelete, onUnlink, raceChoices, onLinkRace, onUnlinkRace, friends, onPaceBand }: Props) {
  const c = useColors()
  const pace = targetPace(goal)
  const margin = targetMargin(goal)
  const target = goalTargetText(goal)
  const result = goalResultText(goal)
  const ahead = recordMargin(goal)
  const days = goal.date ? daysUntil(goal.date) : null
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'
  const summary = goalSummary(goal)
  // Upcoming B and C goals are grey, as on the timeline
  const accent = goal.status === 'upcoming' && goal.priority !== 'A' ? MINOR_GOAL_COLOR : statusColors(goal.status, c).color

  return (
    <Card
      onPress={link ? () => router.push(`/goal/${goal.id}`) : undefined}
      label={link ? `${goal.name}, open the goal` : undefined}
      style={{ borderLeftWidth: 3, borderLeftColor: goal.status === 'done' ? c.border : accent }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <GoalIcon goal={goal} />
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <T style={{ fontWeight: '700', fontSize: 16, flexShrink: 1 }}>{goal.name}</T>
            <PriorityBadge priority={goal.priority} />
            <GoalStatusPill status={goal.status} />
          </View>
          {!!summary && <Caption>{summary}</Caption>}
          {!!friends?.length && (
            <Caption>
              {namesText(friends)} {friends.length === 1 ? 'has' : 'have'} this race too
            </Caption>
          )}
          {showCampaign && goal.campaign_id !== null && (
            <Button
              title={goal.campaign_name ?? 'Campaign'}
              icon="route"
              variant="text"
              onPress={() => router.push(`/campaigns/${goal.campaign_id}`)}
            />
          )}
        </View>
        <View style={{ flexDirection: 'row' }}>
          {onPaceBand && !!goal.distance_meters && !!goal.target_seconds && (
            <IconButton icon="speed" size={20} onPress={onPaceBand} label={`Pace band for ${goal.name}`} />
          )}
          {onEdit && <IconButton icon="edit" size={20} onPress={onEdit} label={`Edit ${goal.name}`} />}
          {onDelete && <IconButton icon="delete_outline" size={20} onPress={onDelete} label={`Delete ${goal.name}`} />}
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 20, rowGap: 8 }}>
        {target ? (
          <Figure value={target} label={`Target${pace ? ` · ${pace}` : ''}`} />
        ) : (
          <Figure value="—" label="No target time" color={c.muted} />
        )}
        {result !== null && (
          <Figure
            value={result}
            label={`${goal.kind === 'pr' ? 'Best so far' : 'Result'}${goal.result_date ? ` · ${formatDate(goal.result_date)}` : ''}`}
          />
        )}
        {margin !== null && (
          <Figure value={signedDuration(margin)} label={margin <= 0 ? 'Under target' : 'Over target'} color={margin <= 0 ? c.positiveText : c.negative} />
        )}
        {goal.record && ahead !== null && (
          <Figure
            value={ahead >= 0 ? `+${recordAmountText(goal.record, ahead, goal.sport)}` : recordAmountText(goal.record, -ahead, goal.sport)}
            label={ahead >= 0 ? 'Beyond target' : 'To go'}
            color={ahead >= 0 ? c.positiveText : undefined}
          />
        )}
        {open && days !== null && <Figure value={countdownText(days)} label={goal.kind === 'pr' ? 'Deadline' : 'Race day'} />}
      </View>

      {goal.result_activity_id !== null && (
        <Button
          title={goal.kind === 'pr' ? 'Open the best effort' : 'Open the race'}
          icon="open_in_new"
          variant="text"
          onPress={() => router.push(`/activity/${goal.result_activity_id}`)}
        />
      )}
      {goal.kind === 'race' && goal.activity_id !== null && onUnlinkRace && (
        <Button title="Not this race: unlink it" icon="link_off" variant="text" color={c.muted} onPress={onUnlinkRace} />
      )}
      {goal.status === 'awaiting' && onLinkRace && (
        raceChoices && raceChoices.length > 0 ? (
          <Select
            label="Which activity was the race?"
            value={undefined}
            options={raceChoices.map((a): [string, string] => [String(a.id), `${a.name} · ${formatDate(a.date)}`])}
            onChange={(id) => onLinkRace(Number(id))}
          />
        ) : (
          <Caption>No race found on {goal.date ? formatDate(goal.date) : 'its date'} yet. It is linked as soon as it is synced.</Caption>
        )
      )}
      {onUnlink && (
        <Button title="Take it out of the campaign" icon="link_off" variant="text" onPress={onUnlink} />
      )}
    </Card>
  )
}
