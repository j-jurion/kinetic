import { Tooltip } from '@mui/material'
import { badgeIcons, type ActivityBadge } from '@kinetic/shared/badges'
import { Icon } from './icons'

/** A medal with the place on it, for podium places: a ribbon above a disc with the number. */
export function PlaceMedal({ place, color, size = 15 }: { place: number; color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block' }}>
      <path d="M6 1h5l3 8H9z M13 1h5l-3 8h-5z" fill={color} opacity={0.6} />
      <circle cx="12" cy="15" r="8" fill={color} />
      <circle cx="12" cy="15" r="6.3" fill="none" stroke="#fff" strokeOpacity={0.5} strokeWidth={1} />
      <text x="12" y="15" dy=".36em" textAnchor="middle" fontSize="10" fontWeight="800" fill="#fff" fontFamily="system-ui, sans-serif">
        {place}
      </text>
    </svg>
  )
}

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
            {b.place ? <PlaceMedal place={b.place} color={b.color} size={size} /> : <Icon name={b.icon} size={size} color={b.color} />}
          </span>
        </Tooltip>
      ))}
    </span>
  )
}
