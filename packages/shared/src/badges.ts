/**
 * Badges of an activity (see app/badges.py), shown as small icons next to its name: one icon
 * per kind of badge, with what it stands for in its tooltip.
 */
import { BRONZE, GOLD, SILVER, distanceLabel, formatDistance, formatDuration, ordinal, sportLabel } from './format'

export type ActivityBadge =
  | { type: 'pr'; rank: number; sport: string; distance_meters: number; seconds: number }
  | { type: 'season_best'; year: number; sport: string; distance_meters: number; seconds: number }
  | { type: 'longest' | 'most_climbing'; sport: string; meters: number }
  | { type: 'podium'; rank: number; scope: 'overall' | 'gender' | 'age_group'; age_group: string | null }
  | { type: 'a_race'; goal_id: number; goal_name: string }
  | { type: 'friends'; count: number; names: string[] }

export interface BadgeIcon {
  key: string
  /** Material icon name. */
  icon: string
  color: string
  /** What the badge stands for, one line per badge of its kind (tooltip, screen readers). */
  title: string
  /** A place to show on a medal instead of the icon (podiums). */
  place?: number
}

const MEDALS: Record<number, string> = { 1: GOLD, 2: SILVER, 3: BRONZE }

// PRs and season bests use the medal of the best efforts tables; a podium a medal with its place
const ICONS: Record<ActivityBadge['type'], { icon: string; color: string }> = {
  pr: { icon: 'military_tech', color: GOLD },
  podium: { icon: 'military_tech', color: GOLD },
  a_race: { icon: 'star', color: '#ef4444' },
  season_best: { icon: 'military_tech', color: GOLD },
  longest: { icon: 'straighten', color: '#3b82f6' },
  most_climbing: { icon: 'landscape', color: '#22c55e' },
  friends: { icon: 'group', color: '#ec4899' },
}

function names(list: string[]): string {
  return list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} & ${list[list.length - 1]}`
}

/** "Personal record: 5 km in 19:30", "3rd in age group M35", ... */
export function badgeTitle(b: ActivityBadge): string {
  switch (b.type) {
    case 'pr': {
      const what = b.rank === 1 ? 'Personal record' : `${ordinal(b.rank)} fastest ever`
      return `${what}: ${distanceLabel(b.distance_meters, b.sport)} in ${formatDuration(b.seconds)}`
    }
    case 'season_best':
      return `Best of ${b.year}: ${distanceLabel(b.distance_meters, b.sport)} in ${formatDuration(b.seconds)}`
    case 'longest':
      return `Longest ${sportLabel(b.sport).toLowerCase()} ever: ${formatDistance(b.meters, b.sport)}`
    case 'most_climbing':
      return `Most climbing of any ${sportLabel(b.sport).toLowerCase()}: ${Math.round(b.meters).toLocaleString('en-US')} m`
    case 'podium': {
      const place = ordinal(b.rank)
      if (b.scope === 'overall') return `Podium: ${place} overall`
      if (b.scope === 'gender') return `Podium: ${place} in the gender ranking`
      return `Podium: ${place} in age group ${b.age_group ?? ''}`.trim()
    }
    case 'a_race':
      return `A-race: ${b.goal_name}`
    case 'friends':
      return `With ${names(b.names)}`
  }
}

/** One icon per kind of badge, in the order the server ranks them (rarest first). */
export function badgeIcons(badges: ActivityBadge[] | undefined): BadgeIcon[] {
  const icons: BadgeIcon[] = []
  for (const b of badges ?? []) {
    if (icons.some((i) => i.key === b.type)) continue
    const same = (badges ?? []).filter((other) => other.type === b.type)
    const { icon, color } = ICONS[b.type]
    icons.push({
      key: b.type,
      icon,
      // PRs and podiums take the colour of their best medal
      color: b.type === 'pr' || b.type === 'podium' ? (MEDALS[b.rank] ?? color) : color,
      title: same.map(badgeTitle).join('\n'),
      place: b.type === 'podium' ? b.rank : undefined,
    })
  }
  return icons
}
