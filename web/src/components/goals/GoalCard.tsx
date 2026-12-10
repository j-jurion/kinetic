import { Button, IconButton, MenuItem, TextField, Tooltip } from '@mui/material'
import type { MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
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
  signedDuration,
  targetMargin,
  targetPace,
} from '@kinetic/shared/goals/goals'
import type { Activity, Goal } from '@kinetic/shared/core/types'
import { Icon } from '../icons'

const STATUS_ICONS: Record<Goal['status'], string> = {
  upcoming: 'schedule',
  awaiting: 'hourglass_top',
  achieved: 'check_circle',
  missed: 'cancel',
  done: 'flag',
}

export function GoalStatusPill({ goal }: { goal: Goal }) {
  return (
    <span className={`status-pill goal-status goal-status--${goal.status}`}>
      <Icon name={STATUS_ICONS[goal.status]} size={15} />
      {GOAL_STATUS_LABELS[goal.status]}
    </span>
  )
}

export function GoalIcon({ goal, size = 22 }: { goal: Goal; size?: number }) {
  return (
    <span className="goal-icon" style={{ color: sportColor(goal.sport) }}>
      <Icon name={goal.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={size} />
    </span>
  )
}

interface Props {
  goal: Goal
  /** Show which campaign it is part of, with a link. */
  showCampaign?: boolean
  /** The card opens the goal's page (its name links there, and so does a click on the card). */
  link?: boolean
  onEdit?: () => void
  onDelete?: () => void
  /** Takes a B or C goal out of its campaign. */
  onUnlink?: () => void
  /** Activities that could be the race of a race goal waiting for one. */
  raceChoices?: Activity[]
  onLinkRace?: (activityId: number) => void
  onUnlinkRace?: () => void
  /** Friends who have the same race as a goal. */
  friends?: string[]
  /** Opens the splits to reach the target. */
  onPaceBand?: () => void
}

/** A goal with its target, countdown or result, and what can be done with it. */
export function GoalCard({ goal, showCampaign, link, onUnlink, onEdit, onDelete, raceChoices, onLinkRace, onUnlinkRace, friends, onPaceBand }: Props) {
  const pace = targetPace(goal)
  const margin = targetMargin(goal)
  const target = goalTargetText(goal)
  const result = goalResultText(goal)
  const ahead = recordMargin(goal)
  const days = goal.date ? daysUntil(goal.date) : null
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'
  const summary = goalSummary(goal)
  const navigate = useNavigate()
  const page = `/goals/${goal.id}`
  // A click on the card opens the goal, unless it was on one of its own controls or links
  const openGoal = (e: MouseEvent) => {
    if (!(e.target as HTMLElement).closest('a, button, input, select, textarea, [role="button"], [role="combobox"], .MuiPopover-root')) navigate(page)
  }

  return (
    <div className={`card w-full goal-card goal-card--${goal.status}${goal.priority !== 'A' ? ' goal-card--minor' : ''}${link ? ' goal-card--link hover-shadow' : ''}`} onClick={link ? openGoal : undefined}>
      <div className="row items-start no-wrap gap-3 w-full">
        <GoalIcon goal={goal} />
        <div className="column gap-0 min-w-0 flex-1">
          <div className="row items-center gap-2">
            {link ? (
              <Link to={page} className="text-weight-bold text-body1 goal-name-link">
                {goal.name}
              </Link>
            ) : (
              <span className="text-weight-bold text-body1">{goal.name}</span>
            )}
            <span className={`goal-priority goal-priority--${goal.priority}`} title={`${goal.priority} goal`}>
              {goal.priority}
            </span>
            <GoalStatusPill goal={goal} />
          </div>
          {summary && <div className="text-caption text-grey-6">{summary}</div>}
          {showCampaign && goal.campaign_id !== null && (
            <Link to={`/campaigns/${goal.campaign_id}`} className="text-caption goal-campaign-link">
              <Icon name="route" size={14} /> {goal.campaign_name}
            </Link>
          )}
          {!!friends?.length && (
            <span className="text-caption goal-friends">
              <Icon name="group" size={14} /> {namesText(friends)} {friends.length === 1 ? 'has' : 'have'} this race too
            </span>
          )}
        </div>
        <div className="row items-center no-wrap gap-0 goal-actions">
          {onPaceBand && !!goal.distance_meters && !!goal.target_seconds && (
            <Tooltip title="Pace band">
              <IconButton size="small" onClick={onPaceBand} aria-label={`Pace band for ${goal.name}`}>
                <Icon name="speed" size={18} />
              </IconButton>
            </Tooltip>
          )}
          {onUnlink && (
            <Tooltip title="Take it out of the campaign">
              <IconButton size="small" onClick={onUnlink} aria-label={`Take ${goal.name} out of the campaign`}>
                <Icon name="link_off" size={18} />
              </IconButton>
            </Tooltip>
          )}
          {onEdit && (
            <Tooltip title="Edit goal">
              <IconButton size="small" onClick={onEdit} aria-label={`Edit ${goal.name}`}>
                <Icon name="edit" size={18} />
              </IconButton>
            </Tooltip>
          )}
          {onDelete && (
            <Tooltip title="Delete goal">
              <IconButton size="small" onClick={onDelete} aria-label={`Delete ${goal.name}`}>
                <Icon name="delete_outline" size={18} />
              </IconButton>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="row items-end gap-6 w-full goal-numbers">
        {target ? (
          <div className="column gap-0">
            <div className="goal-number">{target}</div>
            <div className="text-caption text-grey-6">Target{pace ? ` · ${pace}` : ''}</div>
          </div>
        ) : (
          <div className="column gap-0">
            <div className="goal-number text-grey-6">—</div>
            <div className="text-caption text-grey-6">No target time</div>
          </div>
        )}
        {result !== null && (
          <div className="column gap-0">
            <div className="goal-number">
              {goal.result_activity_id ? <Link to={`/activity/${goal.result_activity_id}`}>{result}</Link> : result}
            </div>
            <div className="text-caption text-grey-6">
              {goal.kind === 'pr' ? 'Best so far' : 'Result'}
              {goal.result_date ? ` · ${formatDate(goal.result_date)}` : ''}
            </div>
          </div>
        )}
        {margin !== null && (
          <div className="column gap-0">
            <div className={`goal-number ${margin <= 0 ? 'text-positive' : 'text-negative'}`}>{signedDuration(margin)}</div>
            <div className="text-caption text-grey-6">{margin <= 0 ? 'Under target' : 'Over target'}</div>
          </div>
        )}
        {goal.record && ahead !== null && (
          <div className="column gap-0">
            <div className={`goal-number ${ahead >= 0 ? 'text-positive' : ''}`}>
              {ahead >= 0 ? `+${recordAmountText(goal.record, ahead, goal.sport)}` : recordAmountText(goal.record, -ahead, goal.sport)}
            </div>
            <div className="text-caption text-grey-6">{ahead >= 0 ? 'Beyond target' : 'To go'}</div>
          </div>
        )}
        {open && days !== null && (
          <div className="column gap-0 ml-auto items-end">
            <div className="goal-number">{countdownText(days)}</div>
            <div className="text-caption text-grey-6">{goal.kind === 'pr' ? 'Deadline' : 'Race day'}</div>
          </div>
        )}
      </div>

      {goal.kind === 'race' && goal.activity_id !== null && onUnlinkRace && (
        <div className="row items-center gap-2 w-full text-caption text-grey-6">
          <Icon name="link" size={16} />
          <span>
            Linked to <Link to={`/activity/${goal.activity_id}`}>the race activity</Link>
            {goal.marked_race ? ', marked as a race' : ''}.
          </span>
          <Button size="small" color="inherit" onClick={onUnlinkRace}>
            Not this one
          </Button>
        </div>
      )}
      {goal.status === 'awaiting' && onLinkRace && (
        <div className="row items-center gap-2 w-full">
          <Icon name="link_off" size={16} className="text-grey-6" />
          {raceChoices && raceChoices.length > 0 ? (
            <TextField
              select
              size="small"
              label="Which activity was the race?"
              value=""
              onChange={(e) => onLinkRace(Number(e.target.value))}
              sx={{ minWidth: 260 }}
            >
              {raceChoices.map((a) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name} · {formatDate(a.date)}
                </MenuItem>
              ))}
            </TextField>
          ) : (
            <span className="text-caption text-grey-6">
              No race found on {goal.date ? formatDate(goal.date) : 'its date'} yet. It is linked as soon as it is synced.
            </span>
          )}
        </div>
      )}
    </div>
  )
}
