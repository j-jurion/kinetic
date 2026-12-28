// The sport profiles campaign suggestions can follow, and which one a goal leads to.

import type { Goal } from '../../core/types'
import { CYCLING_PROFILE } from './cycling'
import { RUNNING_PROFILE } from './running'
import { SWIMMING_PROFILE } from './swimming'
import type { SportProfile } from './types'

export type { SportProfile } from './types'
export { CYCLING_PROFILE } from './cycling'
export { RUNNING_PROFILE } from './running'
export { SWIMMING_PROFILE } from './swimming'

/** Every profile, one per sport family. */
export const PROFILES: SportProfile[] = [RUNNING_PROFILE, SWIMMING_PROFILE, CYCLING_PROFILE]

/** The profile a goal's sport follows, or null when there is none for it. */
export function profileForSport(sport: string): SportProfile | null {
  return PROFILES.find((p) => p.sports.has(sport)) ?? null
}

/** The profile a campaign's main goal leads to: a race or PR over a distance in a sport with a profile. */
export function profileFor(goal: Pick<Goal, 'sport' | 'distance_meters'> | null): SportProfile | null {
  if (!goal || !goal.distance_meters) return null
  return profileForSport(goal.sport)
}

/** Whether a goal can lead suggested sessions and schemes. */
export const canSuggest = (goal: Pick<Goal, 'kind' | 'sport' | 'distance_meters'> | null) => profileFor(goal) !== null
