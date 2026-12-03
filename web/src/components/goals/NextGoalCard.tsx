import { LinearProgress } from '@mui/material'
import { Link } from 'react-router-dom'
import { formatDuration } from '@kinetic/shared/format'
import { campaignPeriod, campaignStateText, countdownText, daysUntil, goalSummary, targetPace } from '@kinetic/shared/goals'
import type { Campaign, Goal } from '@kinetic/shared/types'
import { GoalIcon } from './GoalCard'
import '../../styles/goals.css'

/** The goal you are working towards: countdown, target and how far its campaign has come. */
export function NextGoalCard({ goal, sooner, campaigns, prediction }: {
  goal: Goal
  sooner: Goal | null
  campaigns: Campaign[]
  /** Predicted finish time, e.g. "Predicted 3h 12m 30s, 2:30 under target". */
  prediction?: string | null
}) {
  const campaign = campaigns.find((c) => c.id === goal.campaign_id) ?? null
  const period = campaign ? campaignPeriod(campaign) : null
  const days = goal.date ? daysUntil(goal.date) : null
  const pace = targetPace(goal)
  const summary = goalSummary(goal)
  return (
    <Link to={campaign ? `/campaigns/${campaign.id}` : '/goals'} className="card w-full card-link hover-shadow next-goal">
      <div className="row items-center no-wrap gap-3 w-full">
        <GoalIcon goal={goal} size={26} />
        <div className="column gap-0 min-w-0 flex-1">
          <span className="text-weight-bold text-body1">{goal.name}</span>
          {summary && <span className="text-caption text-grey-6">{summary}</span>}
          {goal.target_seconds !== null && (
            <span className="text-caption text-grey-6">
              Target <b>{formatDuration(goal.target_seconds)}</b>
              {pace && ` · ${pace}`}
            </span>
          )}
        </div>
        {days !== null && (
          <div className="column gap-0 items-end shrink-0">
            <span className="next-goal-countdown">{days < 14 ? days : Math.floor(days / 7)}</span>
            <span className="text-caption text-grey-6">{days < 14 ? (days === 1 ? 'day to go' : 'days to go') : 'weeks to go'}</span>
          </div>
        )}
      </div>
      {campaign && period && (
        <div className="column gap-1 w-full">
          <div className="row items-center justify-between no-wrap w-full gap-2 text-caption">
            <span className="text-weight-medium ellipsis">{campaign.name}</span>
            <span className="text-grey-6 shrink-0">{campaignStateText(period)}</span>
          </div>
          {period.state === 'active' && (
            <LinearProgress variant="determinate" value={period.fraction * 100} className="w-full campaign-progress" />
          )}
        </div>
      )}
      {prediction && <span className="text-caption text-grey-6">{prediction}, from your best effort of the last 12 weeks.</span>}
      {sooner?.date && (
        <span className="text-caption text-grey-6">
          First up: {sooner.name}, {countdownText(daysUntil(sooner.date)).toLowerCase()}.
        </span>
      )}
    </Link>
  )
}
