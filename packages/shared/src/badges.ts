/**
 * Badges of an activity (see app/badges.py): how they read, compact in lists and in full on
 * the activity page.
 */
import { DISTANCE_LABELS, distanceLabel, distanceSlug, filteredUrl, formatDistance, formatDuration, isSwimming, ordinal, sportLabel } from './format'

export type ActivityBadge =
  | { type: 'pr'; rank: number; sport: string; distance_meters: number; seconds: number }
  | { type: 'season_best'; year: number; sport: string; distance_meters: number; seconds: number }
  | { type: 'longest' | 'most_climbing'; sport: string; meters: number }
  | { type: 'podium'; rank: number; scope: 'overall' | 'gender' | 'age_group'; age_group: string | null }
  | { type: 'a_race'; goal_id: number; goal_name: string }
  | { type: 'friends'; count: number; names: string[] }

/** Colour family of a badge; gold, silver and bronze follow the medal colours. */
export type BadgeTone = 'gold' | 'silver' | 'bronze' | 'season' | 'long' | 'climb' | 'a_race' | 'friends'

export interface BadgeView {
  key: string
  /** Material icon name. */
  icon: string
  tone: BadgeTone
  /** Text of the chip. */
  label: string
  /** Longer explanation, for a tooltip or screen readers. */
  title: string
  /** Where the badge comes from, when another page shows it. */
  url?: string
}

const MEDAL_TONES: Record<number, BadgeTone> = { 1: 'gold', 2: 'silver', 3: 'bronze' }
const SHORT_DISTANCES: Record<string, string> = { '1609.34': 'Mile', '21097.5': 'Half', '42195': 'Marathon' }

/** "5K", "Half", "400m": a best-effort distance in a few characters. */
export function shortDistance(distance: number, sport: string): string {
  if (isSwimming(sport)) return `${distance.toFixed(0)}m`
  const key = String(distance)
  if (SHORT_DISTANCES[key]) return SHORT_DISTANCES[key]
  if (distance < 1000 || !Number.isInteger(distance / 1000)) return DISTANCE_LABELS[key]?.replace(' ', '') ?? `${distance}m`
  return `${distance / 1000}K`
}

function effortUrl(sport: string, distance: number): string {
  return filteredUrl(`/best-efforts/${distanceSlug(distance)}`, sport)
}

function friendsText(names: string[]): string {
  if (names.length <= 2) return names.join(' & ')
  if (names.length === 3) return `${names[0]}, ${names[1]} & ${names[2]}`
  return `${names[0]}, ${names[1]} & ${names.length - 2} more`
}

function podiumPlace(b: Extract<ActivityBadge, { type: 'podium' }>): { short: string; full: string } {
  const place = ordinal(b.rank)
  if (b.scope === 'overall') return { short: `${place} place`, full: `${place} overall` }
  if (b.scope === 'gender') return { short: `${place} gender`, full: `${place} in the gender ranking` }
  return { short: `${place} ${b.age_group ?? 'AG'}`, full: `${place} in age group ${b.age_group ?? ''}`.trim() }
}

/** One badge in full, as the activity page shows it. */
export function badgeView(b: ActivityBadge, index = 0): BadgeView {
  const key = `${b.type}-${index}`
  switch (b.type) {
    case 'pr': {
      const what = b.rank === 1 ? 'PR' : `${ordinal(b.rank)} fastest`
      return {
        key,
        icon: 'military_tech',
        tone: MEDAL_TONES[b.rank],
        label: `${what} · ${distanceLabel(b.distance_meters, b.sport)} · ${formatDuration(b.seconds)}`,
        title: b.rank === 1
          ? `Personal record: fastest ${distanceLabel(b.distance_meters, b.sport)} ever (${sportLabel(b.sport).toLowerCase()})`
          : `${ordinal(b.rank)} fastest ${distanceLabel(b.distance_meters, b.sport)} ever (${sportLabel(b.sport).toLowerCase()})`,
        url: effortUrl(b.sport, b.distance_meters),
      }
    }
    case 'season_best':
      return {
        key,
        icon: 'event_available',
        tone: 'season',
        label: `${b.year} best · ${distanceLabel(b.distance_meters, b.sport)} · ${formatDuration(b.seconds)}`,
        title: `Season best: fastest ${distanceLabel(b.distance_meters, b.sport)} of ${b.year}`,
        url: filteredUrl(`/best-efforts/${distanceSlug(b.distance_meters)}`, b.sport, b.year),
      }
    case 'longest':
      return {
        key,
        icon: 'straighten',
        tone: 'long',
        label: `Longest ${sportLabel(b.sport).toLowerCase()} · ${formatDistance(b.meters, b.sport)}`,
        title: `Longest ${sportLabel(b.sport).toLowerCase()} activity ever`,
        url: filteredUrl('/best-efforts/top/distance', b.sport),
      }
    case 'most_climbing':
      return {
        key,
        icon: 'landscape',
        tone: 'climb',
        label: `Most climbing · ${Math.round(b.meters).toLocaleString('en-US')} m`,
        title: `Most climbing of any ${sportLabel(b.sport).toLowerCase()} activity ever`,
        url: filteredUrl('/best-efforts/top/elevation', b.sport),
      }
    case 'podium': {
      const place = podiumPlace(b)
      return { key, icon: 'leaderboard', tone: MEDAL_TONES[b.rank], label: `Podium · ${place.full}`, title: `Podium: ${place.full}` }
    }
    case 'a_race':
      return { key, icon: 'star', tone: 'a_race', label: `A-race · ${b.goal_name}`, title: `The A-race of goal ${b.goal_name}`, url: '/goals' }
    case 'friends':
      return { key, icon: 'group', tone: 'friends', label: `With ${friendsText(b.names)}`, title: `With ${b.names.join(', ')}` }
  }
}

/**
 * The badges of a list row: one chip per kind of badge (PRs and season bests at several
 * distances share one, with "+N"), rarest first, in a few characters each.
 */
export function compactBadges(badges: ActivityBadge[] | undefined): BadgeView[] {
  if (!badges?.length) return []
  const views: BadgeView[] = []
  const seen = new Set<string>()
  for (const b of badges) {
    if (seen.has(b.type)) continue
    seen.add(b.type)
    const same = badges.filter((other) => other.type === b.type)
    const more = same.length > 1 ? ` +${same.length - 1}` : ''
    const titles = same.map((s, i) => badgeView(s, i).title).join('\n')
    const full = badgeView(b)
    switch (b.type) {
      case 'pr':
        views.push({ ...full, label: `${b.rank === 1 ? 'PR' : ordinal(b.rank)} ${shortDistance(b.distance_meters, b.sport)}${more}`, title: titles })
        break
      case 'season_best':
        views.push({ ...full, label: `SB ${shortDistance(b.distance_meters, b.sport)}${more}`, title: titles })
        break
      case 'longest':
        views.push({ ...full, label: 'Longest' })
        break
      case 'most_climbing':
        views.push({ ...full, label: 'Most climbing' })
        break
      case 'podium':
        views.push({ ...full, label: podiumPlace(b).short })
        break
      case 'a_race':
        views.push({ ...full, label: 'A-race', title: full.title })
        break
      case 'friends':
        views.push({ ...full, label: String(b.count) })
        break
    }
  }
  return views
}

/** Colours of each tone for the mobile app (the web app has them in index.css): the tint, and
 * the text on it in light and dark mode. */
export const BADGE_TONE_COLORS: Record<BadgeTone, { base: string; light: string; dark: string }> = {
  gold: { base: '#c9a227', light: '#8a6d0f', dark: '#f0d77a' },
  silver: { base: '#8e9196', light: '#5b5e63', dark: '#d4d6da' },
  bronze: { base: '#c07431', light: '#8a4b16', dark: '#f0b37e' },
  season: { base: '#0d9488', light: '#0f766e', dark: '#5eead4' },
  long: { base: '#2563eb', light: '#1d4ed8', dark: '#93c5fd' },
  climb: { base: '#16a34a', light: '#166534', dark: '#86efac' },
  a_race: { base: '#dc2626', light: '#b91c1c', dark: '#fca5a5' },
  friends: { base: '#db2777', light: '#be185d', dark: '#f9a8d4' },
}
