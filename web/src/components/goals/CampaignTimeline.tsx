import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Tooltip } from '@mui/material'
import { Link } from 'react-router-dom'
import { formatDate, formatDuration, sportColor } from '@kinetic/shared/format/format'
import { GOAL_STATUS_LABELS, goalResultText, goalSummary, mainGoal, timelineLayout } from '@kinetic/shared/goals/goals'
import type { TimelineRange } from '@kinetic/shared/goals/goals'
import type { Campaign, Goal } from '@kinetic/shared/core/types'
import { Icon } from '../icons'

const LANE_HEIGHT = 44

/**
 * Campaigns as bars over time, goals as flags on them (or on a lane of their own), with a
 * line at today. Scrolls sideways on narrow screens.
 */
export function CampaignTimeline({ campaigns, goals, range }: { campaigns: Campaign[]; goals: Goal[]; range: TimelineRange }) {
  const layout = useMemo(() => timelineLayout(campaigns, goals, new Date(), range), [campaigns, goals, range])
  const scroller = useRef<HTMLDivElement>(null)
  // A campaign and its A goal are one thing: hovering either lights up both
  const [hovered, setHovered] = useState<number | null>(null)
  const hoverProps = (campaignId: number | null) =>
    campaignId === null
      ? {}
      : {
          onMouseEnter: () => setHovered(campaignId),
          onMouseLeave: () => setHovered(null),
          onFocus: () => setHovered(campaignId),
          onBlur: () => setHovered(null),
        }
  // On a narrow screen the timeline scrolls sideways: start with today in the middle
  const today = layout?.today ?? null
  useEffect(() => {
    const el = scroller.current
    if (!el || today === null || el.scrollWidth <= el.clientWidth) return
    el.scrollLeft = (today / 100) * el.scrollWidth - el.clientWidth / 2
  }, [today])
  if (!layout) return null
  const height = Math.max(1, layout.lanes) * LANE_HEIGHT

  return (
    <div className="timeline-scroll" ref={scroller}>
      <div className="timeline">
        <div className="timeline-axis">
          {layout.today !== null && (
            <span className="timeline-today-label" style={{ left: `${layout.today}%` }}>
              Today
            </span>
          )}
          {layout.ticks.map((t) => (
            <span key={t.left} className={`timeline-tick ${t.year ? 'timeline-tick--year' : ''}`} style={{ left: `${t.left}%` }}>
              {t.label}
            </span>
          ))}
        </div>
        <div className="timeline-lanes" style={{ height }}>
          {layout.ticks.map((t) => (
            <span key={t.left} className={`timeline-grid ${t.year ? 'timeline-grid--year' : ''}`} style={{ left: `${t.left}%` }} />
          ))}
          {layout.bars.map((bar) => {
            const c = bar.campaign
            const finished = bar.state === 'finished'
            return (
              <Tooltip
                key={c.id}
                title={
                  <div>
                    <b>{c.name}</b>
                    <br />
                    {formatDate(c.start_date)} – {formatDate(c.end_date)}
                    <br />
                    {c.activity_count} activities · {formatDuration(c.duration_seconds)}
                  </div>
                }
              >
                <Link
                  to={`/campaigns/${c.id}`}
                  className={`timeline-bar timeline-bar--${bar.state} ${finished && bar.status ? `timeline-bar--${bar.status}` : ''} ${hovered === c.id ? 'timeline-bar--hover' : ''}`}
                  {...hoverProps(c.id)}
                  style={
                    {
                      left: `${bar.left}%`,
                      width: `${bar.width}%`,
                      top: bar.lane * LANE_HEIGHT + 8,
                      '--sport-color': sportColor(mainGoal(c.goals)?.sport),
                    } as CSSProperties
                  }
                >
                  {bar.state === 'active' && <span className="timeline-bar-progress" style={{ width: `${bar.fraction * 100}%` }} />}
                  <span className="timeline-bar-label">{c.name}</span>
                </Link>
              </Tooltip>
            )
          })}
          {layout.markers.map((m) => {
            const g = m.goal
            const target = `/goals/${g.id}`
            const campaignId = g.priority === 'A' ? g.campaign_id : null
            const props = {
              ...hoverProps(campaignId),
              className: `timeline-marker timeline-marker--${g.priority} timeline-marker--${g.status} ${campaignId !== null && hovered === campaignId ? 'timeline-marker--hover' : ''}`,
              // A goals take their sport's colour; B and C stay silver and bronze
              style: { left: `${m.left}%`, top: m.lane * LANE_HEIGHT + LANE_HEIGHT / 2, ...(g.priority === 'A' ? { color: sportColor(g.sport) } : {}) },
              'aria-label': g.name,
            }
            const icon = <Icon name={g.kind === 'pr' ? 'emoji_events' : 'flag'} size={g.priority === 'A' ? 20 : 15} />
            return (
              <Tooltip
                key={g.id}
                title={
                  <div>
                    <b>{g.name}</b> · {g.priority} goal
                    <br />
                    {goalSummary(g)}
                    <br />
                    {GOAL_STATUS_LABELS[g.status]}
                    {goalResultText(g) ? ` · ${goalResultText(g)}` : ''}
                  </div>
                }
              >
                {target ? (
                  <Link to={target} {...props}>
                    {icon}
                  </Link>
                ) : (
                  <span tabIndex={0} {...props}>
                    {icon}
                  </span>
                )}
              </Tooltip>
            )
          })}
          {layout.today !== null && <span className="timeline-today" style={{ left: `${layout.today}%` }} />}
        </div>
      </div>
    </div>
  )
}
