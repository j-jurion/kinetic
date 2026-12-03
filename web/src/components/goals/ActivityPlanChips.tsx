import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { formatDuration } from '@kinetic/shared/format'
import { campaignWeekText, targetMargin } from '@kinetic/shared/goals'
import type { ActivityPlan, Goal } from '@kinetic/shared/types'
import { Icon } from '../icons'
import '../../styles/goals.css'

/** "Rotterdam Marathon · 2:30 under target": a goal and how this activity did on it. */
function goalText(goal: Goal): string {
  const margin = targetMargin(goal)
  if (goal.kind === 'pr') return `${goal.name} · ${goal.status === 'achieved' ? 'reached' : 'best effort'}`
  if (margin === null) return goal.result_seconds ? `${goal.name} · ${formatDuration(goal.result_seconds)}` : goal.name
  if (Math.round(margin) === 0) return `${goal.name} · right on target`
  return `${goal.name} · ${formatDuration(Math.abs(Math.round(margin)))} ${margin < 0 ? 'under' : 'over'} target`
}

/**
 * Chips in the activity header for the goals the activity was the race or record of, and
 * the campaigns it counts towards. Shows nothing while loading, without any, or when the
 * server does not know about goals.
 */
export function ActivityPlanChips({ activityId }: { activityId: number }) {
  const [plan, setPlan] = useState<ActivityPlan | null>(null)
  useEffect(() => {
    let current = true
    setPlan(null)
    api
      .get<ActivityPlan>(`/activities/${activityId}/plan`)
      .then((result) => current && setPlan(result))
      .catch(() => current && setPlan(null))
    return () => {
      current = false
    }
  }, [activityId])

  if (!plan || (!plan.goals.length && !plan.campaigns.length)) return null
  return (
    <div className="plan-chips">
      {plan.goals.map((goal) => (
        <Link
          key={`goal-${goal.id}`}
          to={goal.campaign_id !== null ? `/campaigns/${goal.campaign_id}` : '/goals'}
          className={`plan-chip goal-status--${goal.status}`}
          title={goal.kind === 'pr' ? 'Personal record goal' : 'Race goal'}
        >
          <Icon name={goal.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={14} />
          {goalText(goal)}
        </Link>
      ))}
      {plan.campaigns.map((campaign) => (
        <Link
          key={`campaign-${campaign.id}`}
          to={`/campaigns/${campaign.id}`}
          className={`plan-chip plan-chip--campaign${campaign.excluded ? ' plan-chip--excluded' : ''}`}
          title={campaign.excluded ? 'Taken out of this campaign' : 'Counts towards this campaign'}
        >
          <Icon name="route" size={14} />
          {campaign.name} · {campaign.excluded ? 'excluded' : campaignWeekText(campaign)}
        </Link>
      ))}
    </div>
  )
}
