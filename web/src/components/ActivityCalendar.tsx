import { useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { Tooltip } from '@mui/material'
import { km } from '@kinetic/shared/activities/activityList'
import { monthCalendar } from '@kinetic/shared/activities/dashboard'
import type { CalendarDay } from '@kinetic/shared/activities/dashboard'
import { formatDistance, formatDuration, sportColor, sportLabel } from '@kinetic/shared/format/format'
import type { ActivityRow } from '@kinetic/shared/core/types'
import { Icon, SportIcon } from './icons'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** Icons a day shows before it sums up the rest as "+n". */
const MAX_ICONS = 3

function ActivityChip({ activity }: { activity: ActivityRow }) {
  const color = sportColor(activity.sport)
  const details = [
    sportLabel(activity.sport),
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
        <SportIcon sport={activity.sport} size={15} />
      </Link>
    </Tooltip>
  )
}

function Day({ day }: { day: CalendarDay }) {
  const shown = day.activities.slice(0, MAX_ICONS)
  const more = day.activities.length - shown.length
  const classes = ['calendar-day']
  if (!day.inMonth) classes.push('calendar-day--outside')
  if (day.isToday) classes.push('calendar-day--today')
  if (day.activities.length && day.inMonth) classes.push('calendar-day--active')
  return (
    <div className={classes.join(' ')}>
      <span className="calendar-date">{day.date.getDate()}</span>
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
    </div>
  )
}

/**
 * A month of activities, one sport-coloured icon per activity on its day. Starts at the current
 * month and can step back to `earliest` (the first month the given activities cover).
 */
export function ActivityCalendar({ activities, earliest }: { activities: ActivityRow[]; earliest: Date }) {
  const today = new Date()
  const current = new Date(today.getFullYear(), today.getMonth(), 1)
  const [month, setMonth] = useState(current)
  const cal = useMemo(() => monthCalendar(activities, month), [activities, month])
  const first = new Date(earliest.getFullYear(), earliest.getMonth(), 1)
  const canBack = month > first
  const canForward = month < current
  const step = (by: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const title = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  return (
    <div className="card w-full dashboard-panel calendar">
      <div className="row items-center justify-between no-wrap w-full gap-2">
        <div className="row items-center no-wrap gap-2">
          <Icon name="calendar_month" size={20} className="text-primary" />
          <span className="card-title">{title}</span>
        </div>
        <div className="row items-center no-wrap gap-1">
          {month < current && (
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
      </div>

      <div className="calendar-grid" role="grid" aria-label={`Activities in ${title}`}>
        {WEEKDAYS.map((d) => (
          <div key={d} className="calendar-weekday">
            {d}
          </div>
        ))}
        {cal.weeks.flat().map((day) => (
          <Day key={day.date.getTime()} day={day} />
        ))}
      </div>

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
