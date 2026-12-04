import { Link } from 'react-router-dom'
import { Tooltip } from '@mui/material'
import { badgeView, compactBadges, type ActivityBadge, type BadgeView } from '@kinetic/shared/badges'
import { Icon } from './icons'

function Chip({ view, compact }: { view: BadgeView; compact: boolean }) {
  const className = `activity-badge activity-badge--${view.tone}${compact ? ' activity-badge--compact' : ''}`
  const content = (
    <>
      <Icon name={view.icon} size={compact ? 13 : 15} />
      <span>{view.label}</span>
    </>
  )
  // In a list the whole row is already a link, so chips there only explain themselves
  const chip = !compact && view.url ? (
    <Link to={view.url} className={className} aria-label={view.title}>
      {content}
    </Link>
  ) : (
    <span className={className} role="img" aria-label={view.title}>
      {content}
    </span>
  )
  return (
    <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{view.title}</span>}>
      {chip}
    </Tooltip>
  )
}

/**
 * What an activity stands out for: PRs, season bests, longest, most climbing, podiums, an
 * A-race, friends. `compact` (lists) shows one short chip per kind, at most `max` of them;
 * otherwise every badge in full, as below the title of the activity page.
 */
export function ActivityBadges({
  badges,
  compact = false,
  max = 3,
}: {
  badges: ActivityBadge[] | undefined
  compact?: boolean
  max?: number
}) {
  if (!badges?.length) return null
  if (!compact) {
    return (
      <div className="activity-badges activity-badges--full">
        {badges.map((b, i) => (
          <Chip key={`${b.type}-${i}`} view={badgeView(b, i)} compact={false} />
        ))}
      </div>
    )
  }
  const views = compactBadges(badges)
  const shown = views.slice(0, max)
  const hidden = views.slice(max)
  return (
    <span className="activity-badges">
      {shown.map((view) => (
        <Chip key={view.key} view={view} compact />
      ))}
      {hidden.length > 0 && (
        <Tooltip title={<span style={{ whiteSpace: 'pre-line' }}>{hidden.map((v) => v.title).join('\n')}</span>}>
          <span className="activity-badge activity-badge--more activity-badge--compact" role="img" aria-label={`${hidden.length} more badges`}>
            +{hidden.length}
          </span>
        </Tooltip>
      )}
    </span>
  )
}
