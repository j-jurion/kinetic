import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Tooltip } from '@mui/material'
import { km } from '@kinetic/shared/activities/activityList'
import { monthCalendar } from '@kinetic/shared/activities/dashboard'
import type { CalendarCampaignDay, CalendarDay } from '@kinetic/shared/activities/dashboard'
import { activitySport, formatDistance, formatDuration, parseDate, sportColor, sportLabel } from '@kinetic/shared/format/format'
import { GOAL_STATUS_LABELS, PRIORITY_LABELS } from '@kinetic/shared/goals/goals'
import type { ActivityRow, Campaign, Goal } from '@kinetic/shared/core/types'
import { Icon, SportIcon } from './icons'
import '../styles/goals.css'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** Icons a day shows before it sums up the rest as "+n". */
const MAX_ICONS = 3
/** Campaign colours, by their order in the month: the app's own colour first. */
const CAMPAIGN_COLORS = ['var(--primary)', '#8b5cf6', '#0ea5e9', '#14b8a6']
const NO_GOALS: Goal[] = []
const NO_CAMPAIGNS: Campaign[] = []
/** Set while the campaigns are hidden from the calendar, in this browser. */
const HIDE_CAMPAIGNS_KEY = 'kinetic-calendar-hide-campaigns'

function savedShowCampaigns(): boolean {
  try {
    return localStorage.getItem(HIDE_CAMPAIGNS_KEY) === null
  } catch {
    // Storage blocked: shown, the default
    return true
  }
}

function saveShowCampaigns(show: boolean): void {
  try {
    if (show) localStorage.removeItem(HIDE_CAMPAIGNS_KEY)
    else localStorage.setItem(HIDE_CAMPAIGNS_KEY, '1')
  } catch {
    // Storage blocked: the choice lasts until the page is left
  }
}

const shortDate = (value: string) =>
  parseDate(value)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? value

function ActivityChip({ activity }: { activity: ActivityRow }) {
  const color = sportColor(activitySport(activity))
  const details = [
    sportLabel(activitySport(activity)),
    activity.distance_meters ? formatDistance(activity.distance_meters, activity.sport) : null,
    activity.duration_seconds ? formatDuration(activity.duration_seconds) : null,
  ].filter(Boolean)
  return (
    <Tooltip
      title={
        <span className="column gap-0">
          <strong>{activity.name}</strong>
          <span>{details.join(' · ')}</span>
        </span>
      }
    >
      <Link
        to={`/activity/${activity.id}`}
        className="calendar-chip"
        style={{ '--sport': color } as CSSProperties}
        aria-label={`${activity.name}, ${details.join(', ')}`}
      >
        <SportIcon sport={activitySport(activity)} size={15} />
      </Link>
    </Tooltip>
  )
}

/** A race day or PR deadline: a flag (or trophy) in the colour of its priority. */
function GoalMarker({ goal }: { goal: Goal }) {
  const details = [PRIORITY_LABELS[goal.priority], GOAL_STATUS_LABELS[goal.status]]
  return (
    <Tooltip
      title={
        <span className="column gap-0">
          <strong>{goal.name}</strong>
          <span>{details.join(' · ')}</span>
          {goal.campaign_name && <span>Campaign: {goal.campaign_name}</span>}
        </span>
      }
    >
      <Link
        to={`/goals/${goal.id}`}
        className={`calendar-goal calendar-goal--${goal.priority} calendar-goal--${goal.status}`}
        aria-label={`Goal: ${goal.name}, ${details.join(', ')}`}
      >
        <Icon name={goal.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={13} />
      </Link>
    </Tooltip>
  )
}

/** One day's piece of a campaign's bar along the bottom of the days it runs. */
function CampaignBar({ part, color, column }: { part: CalendarCampaignDay; color: string; column: number }) {
  const classes = ['calendar-campaign']
  if (part.starts) classes.push('calendar-campaign--start')
  if (part.ends) classes.push('calendar-campaign--end')
  if (column === 0) classes.push('calendar-campaign--monday')
  if (column === 6) classes.push('calendar-campaign--sunday')
  const c = part.campaign
  return (
    <Tooltip title={`${c.name} · ${shortDate(c.start_date)} – ${shortDate(c.end_date)}`}>
      <span className={classes.join(' ')} style={{ '--campaign': color, '--lane': part.lane } as CSSProperties} />
    </Tooltip>
  )
}

function Day({ day, column, colors }: { day: CalendarDay; column: number; colors: Map<number, string> }) {
  const shown = day.activities.slice(0, MAX_ICONS)
  const more = day.activities.length - shown.length
  const classes = ['calendar-day']
  if (!day.inMonth) classes.push('calendar-day--outside')
  if (day.isToday) classes.push('calendar-day--today')
  if (day.activities.length && day.inMonth) classes.push('calendar-day--active')
  if (day.goals.some((g) => g.priority === 'A')) classes.push('calendar-day--race')
  return (
    <div className={classes.join(' ')}>
      <div className="calendar-day-head">
        <span className="calendar-date">{day.date.getDate()}</span>
        {day.goals.map((g) => (
          <GoalMarker key={g.id} goal={g} />
        ))}
      </div>
      {day.activities.length > 0 && (
        <div className="calendar-chips">
          {shown.map((a) => (
            <ActivityChip key={a.id} activity={a} />
          ))}
          {more > 0 && (
            <Tooltip title={day.activities.slice(MAX_ICONS).map((a) => a.name).join(', ')}>
              <span className="calendar-more">+{more}</span>
            </Tooltip>
          )}
        </div>
      )}
      {day.campaigns.map((part) => (
        <CampaignBar key={part.campaign.id} part={part} column={column} color={colors.get(part.campaign.id) ?? CAMPAIGN_COLORS[0]} />
      ))}
    </div>
  )
}

/** The first day of the month of the latest goal or campaign end still ahead, if any. */
function lastPlannedMonth(goals: Goal[], campaigns: Campaign[], today: Date): Date | null {
  let latest: Date | null = null
  for (const value of [...goals.map((g) => g.date), ...campaigns.map((c) => c.end_date)]) {
    const date = parseDate(value)
    if (date && date > today && (!latest || date > latest)) latest = date
  }
  return latest && new Date(latest.getFullYear(), latest.getMonth(), 1)
}

interface Props {
  activities: ActivityRow[]
  /** The first day the activities cover: the calendar steps back to its month. */
  earliest: Date
  goals?: Goal[]
  campaigns?: Campaign[]
}

/**
 * A month of activities, one sport-coloured icon per activity on its day, with goals flagged on
 * their date and campaigns as bars along the days they run. Starts at the current month; steps
 * back to `earliest` and ahead to the last goal or campaign planned.
 */
export function ActivityCalendar({ activities, earliest, goals = NO_GOALS, campaigns = NO_CAMPAIGNS }: Props) {
  const today = new Date()
  const current = new Date(today.getFullYear(), today.getMonth(), 1)
  const [month, setMonth] = useState(current)
  const [showCampaigns, setShowCampaigns] = useState(savedShowCampaigns)
  const toggleCampaigns = () => {
    saveShowCampaigns(!showCampaigns)
    setShowCampaigns(!showCampaigns)
  }
  const shownCampaigns = showCampaigns ? campaigns : NO_CAMPAIGNS
  const cal = useMemo(
    () => monthCalendar(activities, month, { goals, campaigns: shownCampaigns }),
    [activities, month, goals, shownCampaigns],
  )
  const first = new Date(earliest.getFullYear(), earliest.getMonth(), 1)
  const last = lastPlannedMonth(goals, campaigns, today) ?? current
  const canBack = month > first
  const canForward = month < last
  const step = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const title = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const colors = new Map(cal.campaigns.map(({ campaign }, i) => [campaign.id, CAMPAIGN_COLORS[i % CAMPAIGN_COLORS.length]]))
  const monthGoals = cal.weeks.flat().filter((d) => d.inMonth).flatMap((d) => d.goals)

  return (
    <div className="card w-full dashboard-panel calendar">
      <div className="row items-center justify-between no-wrap w-full gap-2">
        <div className="row items-center no-wrap gap-2">
          <Icon name="calendar_month" size={20} className="text-primary" />
          <span className="card-title">{title}</span>
        </div>
        <div className="row items-center no-wrap gap-1">
          {campaigns.length > 0 && (
            <button
              type="button"
              className="calendar-toggle"
              aria-pressed={showCampaigns}
              aria-label="Training campaigns"
              onClick={toggleCampaigns}
              title={showCampaigns ? 'Hide training campaigns' : 'Show training campaigns'}
            >
              <Icon name={showCampaigns ? 'visibility' : 'visibility_off'} size={16} />
              <span className="calendar-toggle-text">Campaigns</span>
            </button>
          )}
          {month.getTime() !== current.getTime() && (
            <button type="button" className="calendar-today" onClick={() => setMonth(current)}>
              Today
            </button>
          )}
          <button type="button" className="calendar-nav" onClick={() => step(-1)} disabled={!canBack} aria-label="Previous month">
            <Icon name="chevron_left" size={20} />
          </button>
          <button type="button" className="calendar-nav" onClick={() => step(1)} disabled={!canForward} aria-label="Next month">
            <Icon name="chevron_right" size={20} />
          </button>
        </div>
      </div>

      <div className="calendar-summary">
        <span>
          <strong>{cal.count}</strong> {cal.count === 1 ? 'activity' : 'activities'}
        </span>
        <span>
          <strong>{cal.activeDays}</strong> active {cal.activeDays === 1 ? 'day' : 'days'}
        </span>
        {cal.meters > 0 && (
          <span>
            <strong>{km(cal.meters)}</strong>
          </span>
        )}
        {monthGoals.length > 0 && (
          <span>
            <strong>{monthGoals.length}</strong> {monthGoals.length === 1 ? 'goal' : 'goals'}
          </span>
        )}
      </div>

      <div
        className="calendar-grid"
        role="group"
        aria-label={`Activities in ${title}`}
        style={{ '--lanes': cal.lanes } as CSSProperties}
      >
        {WEEKDAYS.map((d) => (
          <div key={d} className="calendar-weekday">
            {d}
          </div>
        ))}
        {cal.weeks.flatMap((week) =>
          week.map((day, column) => <Day key={day.date.getTime()} day={day} column={column} colors={colors} />),
        )}
      </div>

      {cal.campaigns.length > 0 && (
        <div className="calendar-legend calendar-legend--campaigns">
          {cal.campaigns.map(({ campaign }) => (
            <Link key={campaign.id} to={`/campaigns/${campaign.id}`} className="calendar-legend-item calendar-legend-campaign">
              <span className="calendar-legend-bar" style={{ background: colors.get(campaign.id) }} />
              <span className="ellipsis">{campaign.name}</span>
              <span className="calendar-legend-dates">
                {shortDate(campaign.start_date)} – {shortDate(campaign.end_date)}
              </span>
            </Link>
          ))}
        </div>
      )}

      {cal.sports.length > 0 && (
        <div className="calendar-legend">
          {cal.sports.map((sport) => (
            <span key={sport} className="calendar-legend-item">
              <span className="calendar-legend-dot" style={{ background: sportColor(sport) }} />
              {sportLabel(sport)}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
