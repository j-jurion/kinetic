// The sport profiles campaign suggestions can follow, and which one a goal leads to.

import type { Goal } from '../../core/types'
import { isMultisport } from '../../training/training'
import { CYCLING_PROFILE } from './cycling'
import { multisportProfile } from './multisport'
import { RUNNING_PROFILE } from './running'
import { SWIMMING_PROFILE } from './swimming'
import type { SportProfile } from './types'

export type { SportProfile } from './types'
export { CYCLING_PROFILE } from './cycling'
export { RUNNING_PROFILE } from './running'
export { SWIMMING_PROFILE } from './swimming'

/** The profiles of single sports; those of multisport races are made from their legs (multisport.ts). */
export const PROFILES: SportProfile[] = [RUNNING_PROFILE, SWIMMING_PROFILE, CYCLING_PROFILE]

/** The profile a goal's sport follows, or null when there is none for it. */
export function profileForSport(sport: string): SportProfile | null {
  return PROFILES.find((p) => p.sports.has(sport)) ?? null
}

/** What of a goal says which profile it follows. */
export type ProfileGoal = Pick<Goal, 'sport' | 'distance_meters'> & Partial<Pick<Goal, 'legs' | 'kind' | 'target_seconds'>>

/**
 * The profile a campaign's main goal leads to: a race or PR over a distance in a sport with a
 * profile, or a multisport race whose legs are known and all swims, rides or runs.
 */
export function profileFor(goal: ProfileGoal | null): SportProfile | null {
  if (!goal || !goal.distance_meters) return null
  if (isMultisport(goal.sport)) return multisportProfile(goal)
  return profileForSport(goal.sport)
}

/** Whether a goal can lead suggested sessions and schemes. */
export const canSuggest = (goal: ProfileGoal | null) => profileFor(goal) !== null
