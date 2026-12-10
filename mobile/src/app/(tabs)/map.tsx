import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import { qs } from '@kinetic/shared/core/api'
import { formatDate, formatDistance, formatDuration, sportColor, sportLabel } from '@kinetic/shared/format/format'
import { RECENT_AREA_MAX_ZOOM, recentArea } from '@kinetic/shared/maps/mapView'
import type { MapData, MapRoute } from '@kinetic/shared/core/types'
import { Icon, SportIcon } from '../../components/Icon'
import { LeafletView } from '../../components/LeafletView'
import type { MapSpec } from '../../components/LeafletView'
import { Button, Caption, Card, FilterChip, LoadFailed, Loading, T, loadErrorText, useColors } from '../../components/ui'
import { api } from '../../lib/api'

/** Every route on one map, coloured by sport; tap a route to list the activities under it. */
export default function MapScreen() {
  const c = useColors()
  const [available, setAvailable] = useState<string[] | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [data, setData] = useState<MapData | null>(null)
  const [tapped, setTapped] = useState<MapRoute[]>([])

  const [loadError, setLoadError] = useState<Error | null>(null)
  const load = useCallback(() => {
    setLoadError(null)
    api.get<MapData>('/map').then(
      (result) => {
        setAvailable(result.available)
        setSelected(result.available)
        setData(result)
      },
      (error: Error) => setLoadError(error),
    )
  }, [])
  useEffect(load, [load])

  // Each selection supersedes the previous one, so a slow answer never replaces newer routes
  const latest = useRef(0)
  const select = (next: string[]) => {
    const id = ++latest.current
    setSelected(next)
    setTapped([])
    if (!next.length) return setData(null)
    api.get<MapData>(`/map${qs({ sports: next.join(',') })}`).then((result) => id === latest.current && setData(result))
  }
  const toggle = (sport: string) =>
    select(selected.includes(sport) ? selected.filter((s) => s !== sport) : (available ?? []).filter((s) => s === sport || selected.includes(s)))

  const spec = useMemo((): MapSpec => {
    const routes = selected.length ? data?.routes ?? [] : []
    return {
      lines: routes.map((r) => ({ coords: r.coords, color: sportColor(r.sport, '#6b7280'), weight: 3, opacity: 0.75, id: r.id })),
      pinSmall: true,
      // Open on the area of the latest activity; a button zooms out to every route
      focus: recentArea(routes),
      focusMaxZoom: RECENT_AREA_MAX_ZOOM,
      // A filter change keeps the map where it is
      keepView: true,
    }
  }, [data, selected])
  const byId = useMemo(() => new Map((data?.routes ?? []).map((r) => [r.id, r])), [data])

  if (loadError && !available) return <LoadFailed message={loadErrorText('The map', loadError)} onRetry={load} />
  if (!available) return <Loading />
  const summary =
    selected.length && data
      ? [`${data.counts.drawn} of ${data.counts.total} activities drawn`, data.counts.without_gps ? `${data.counts.without_gps} have no GPS data` : '']
          .filter(Boolean)
          .join(' · ')
      : 'No activity types selected.'

  return (
    <View style={{ flex: 1, backgroundColor: c.background, padding: 12, gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {available.map((sport) => {
          const color = sportColor(sport, '#6b7280')
          const on = selected.includes(sport)
          return (
            <FilterChip
              key={sport}
              label={sportLabel(sport)}
              on={on}
              color={color}
              icon={<SportIcon sport={sport} size={14} color={color} />}
              onPress={() => toggle(sport)}
            />
          )
        })}
        <Button title="All" variant="text" onPress={() => select(available)} />
        <Button title="None" variant="text" color={c.muted} onPress={() => select([])} />
      </View>

      {!available.length ? (
        <Caption>No activities with GPS data yet.</Caption>
      ) : (
        // Stays mounted with no sports selected, so the map keeps its place
        <View style={{ flex: 1 }}>
          <LeafletView spec={spec} height="100%" label="Map of all activities; tap a route to list the activities under it. They are also listed on the Activities tab." onTap={(ids) => setTapped(ids.map((id) => byId.get(id)).filter((r): r is MapRoute => !!r))} />
        </View>
      )}
      <Caption>{summary} · tap a route for its activities</Caption>

      {tapped.length > 0 && (
        <Card style={{ position: 'absolute', left: 12, right: 12, bottom: 12, maxHeight: '45%', gap: 4 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T style={{ fontWeight: '700' }}>{tapped.length === 1 ? '1 activity' : `${tapped.length} overlapping activities`}</T>
            <Pressable onPress={() => setTapped([])} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={20} color={c.muted} />
            </Pressable>
          </View>
          {tapped.slice(0, 15).map((r) => (
            <Pressable
              key={r.id}
              onPress={() => router.push(`/activity/${r.id}`)}
              accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}
            >
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: sportColor(r.sport, '#6b7280') }} />
              <View style={{ flex: 1 }}>
                <T numberOfLines={1} style={{ fontWeight: '600' }}>{r.name}</T>
                <T muted style={{ fontSize: 12 }}>
                  {[formatDate(r.date), r.distance_meters ? formatDistance(r.distance_meters, r.sport) : '', formatDuration(r.duration_seconds || 0)].filter(Boolean).join(' · ')}
                </T>
              </View>
              <Icon name="chevron_right" size={20} color={c.muted} />
            </Pressable>
          ))}
          {tapped.length > 15 && <Caption>+{tapped.length - 15} more · zoom in to narrow down</Caption>}
        </Card>
      )}
    </View>
  )
}
