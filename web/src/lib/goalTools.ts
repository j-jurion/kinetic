// Goals helpers of the web app that are not components.
import { useEffect, useState } from 'react'
import { api } from './api'

/** Download the dated goals as a calendar file. */
export function downloadGoalsCalendar(ics: string) {
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'kinetic-goals.ics'
  link.click()
  URL.revokeObjectURL(url)
}

/** Names of the friends who have the same race, per goal id; empty without any (or on an older server). */
export function useGoalFriends(): Map<number, string[]> {
  const [friends, setFriends] = useState<Map<number, string[]>>(new Map())
  useEffect(() => {
    api
      .get<{ goal_id: number; friends: { id: number; name: string }[] }[]>('/goals/friends')
      .then((rows) => setFriends(new Map(rows.map((r) => [r.goal_id, r.friends.map((f) => f.name)]))))
      .catch(() => undefined)
  }, [])
  return friends
}
