import { useMemo } from 'react'
import { useApi } from './useApi'

/** Names of the friends who have the same race, per goal id; empty without any (or on an older server). */
export function useGoalFriends(): Map<number, string[]> {
  const { data } = useApi<{ goal_id: number; friends: { id: number; name: string }[] }[]>('/goals/friends')
  return useMemo(() => new Map((data ?? []).map((r) => [r.goal_id, r.friends.map((f) => f.name)])), [data])
}
