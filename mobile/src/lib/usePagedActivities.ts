// The same paging as the web app (web/src/lib/usePagedActivities.ts), with the mobile API client.
import { useCallback, useEffect, useRef, useState } from 'react'
import { activityPagePath, activityTotalsPath, appendPage, nextPageCursor } from '@kinetic/shared/activities/activityList'
import type { ActivityFilters, Totals } from '@kinetic/shared/activities/activityList'
import type { ActivityRow } from '@kinetic/shared/core/types'
import { api } from './api'

export interface PagedActivities {
  /** The pages loaded so far, newest first; null until the first page arrives. */
  activities: ActivityRow[] | null
  /** Totals of every activity the filters list, not only the loaded ones. */
  totals: Totals | null
  hasMore: boolean
  loadingMore: boolean
  /** Why the first page could not be loaded, or null. */
  error: Error | null
  loadMore: () => void
  /** Start again from the first page (after an edit, delete, import or pull to refresh). */
  reload: () => void
}

/**
 * The activities for a list, a page at a time, with the totals of all of them. Changing the
 * filters (or `version`) starts again from the first page; a response that arrives after
 * that, or after a newer reload, is dropped.
 */
export function usePagedActivities(filters: ActivityFilters, version = 0): PagedActivities {
  const { sport, year, friend, since, until } = filters
  const search = filters.search?.trim() || null
  const [activities, setActivities] = useState<ActivityRow[] | null>(null)
  const [totals, setTotals] = useState<Totals | null>(null)
  const [cursor, setCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const generation = useRef(0)
  const [reloads, setReloads] = useState(0)

  useEffect(() => {
    const current = ++generation.current
    const selection = { sport, year, friend, since, until, search }
    setActivities(null)
    setError(null)
    setTotals(null)
    setCursor(null)
    setLoadingMore(false)
    api.get<ActivityRow[]>(activityPagePath(selection)).then(
      (page) => {
        if (current !== generation.current) return
        setActivities(page)
        setCursor(nextPageCursor(page))
      },
      (e: Error) => current === generation.current && setError(e),
    )
    api.get<Totals>(activityTotalsPath(selection)).then(
      (result) => {
        if (current === generation.current) setTotals(result)
      },
      () => {},
    )
  }, [sport, year, friend, since, until, search, version, reloads])

  const loadMore = useCallback(() => {
    if (!cursor || loadingMore) return
    const current = generation.current
    setLoadingMore(true)
    api.get<ActivityRow[]>(activityPagePath({ sport, year, friend, since, until, search }, cursor)).then(
      (page) => {
        if (current !== generation.current) return
        setActivities((rows) => appendPage(rows ?? [], page))
        setCursor(nextPageCursor(page))
        setLoadingMore(false)
      },
      () => current === generation.current && setLoadingMore(false),
    )
  }, [cursor, loadingMore, sport, year, friend, since, until, search])

  const reload = useCallback(() => setReloads((n) => n + 1), [])

  return { activities, totals, hasMore: cursor !== null, loadingMore, error, loadMore, reload }
}
