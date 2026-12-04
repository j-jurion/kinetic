import { Tooltip } from '@mui/material'
import { badgeIcons, type ActivityBadge } from '@kinetic/shared/badges'
import { Icon } from './icons'

/**
 * Small icons next to an activity's name for what it stands out for (PRs, season bests,
 * longest, most climbing, podiums, an A-race, friends), each explained in its tooltip.
 */
export function ActivityBadges({ badges, size = 15 }: { badges: ActivityBadge[] | undefined; size?: number }) {
  const icons = badgeIcons(badges)
  if (!icons.length) return null
  return (
    <span className="activity-badges">
      {icons.map((b) => (
        <Tooltip key={b.key} title={<span style={{ whiteSpace: 'pre-line' }}>{b.title}</span>}>
          <span role="img" aria-label={b.title} style={{ display: 'inline-flex' }}>
            <Icon name={b.icon} size={size} color={b.color} />
          </span>
        </Tooltip>
      ))}
    </span>
  )
}
