import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import { qs } from '@kinetic/shared/core/api'
import { activitySport, formatDate, formatDistance, formatDuration, parseDateInput, sportColor, sportLabel } from '@kinetic/shared/format/format'
import { MAP_PERIODS, RECENT_AREA_MAX_ZOOM, defaultMapSports, mapSportsChoice, periodRange, recentArea } from '@kinetic/shared/maps/mapView'
import type { MapMode, MapPeriod } from '@kinetic/shared/maps/mapView'
import type { MapData, MapRoute } from '@kinetic/shared/core/types'
import { DateField } from '../../components/DateField'
import { Icon, SportIcon } from '../../components/Icon'
import { LeafletView } from '../../components/LeafletView'
import type { MapSpec } from '../../components/LeafletView'
import { Button, Caption, Card, FilterChip, LoadFailed, Loading, Select, T, Toggle, loadErrorText, useColors } from '../../components/ui'
import { api } from '../../lib/api'

/** A dd-mm-yyyy date field's value as YYYY-MM-DD, or '' while it is empty or unfinished. */
const isoDay = (value: string) => parseDateInput(value)?.slice(0, 10) ?? ''

const MODES: [MapMode, string][] = [
  ['lines', 'Routes'],
  ['heat', 'Heatmap'],
]

/**
 * Every route on one map, coloured by sport or as a heatmap of the roads used most, for a period;
 * tap a route to list the activities under it. The same filters as web/src/pages/Map.tsx.
 */
export default function MapScreen() {
  const c = useColors()
  const [available, setAvailable] = useState<string[] | null>(null)
  // The sports drawn; null for the default ones: all but virtual cycling
  const [sports, setSports] = useState<string[] | null>(null)
  const [period, setPeriod] = useState<MapPeriod>('all')
  // A custom period's days, as the date fields hold them (dd-mm-yyyy)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [mode, setMode] = useState<MapMode>('lines')
  const [data, setData] = useState<MapData | null>(null)
  const [tapped, setTapped] = useState<MapRoute[]>([])
  const [loadError, setLoadError] = useState<Error | null>(null)

  const selected = sports ?? defaultMapSports(available ?? [])
  const { since, until } = periodRange({ period, since: isoDay(from), until: isoDay(to) })
  const sportsKey = sports?.join(',') ?? null

  // Each change supersedes the previous request, so a slow answer never replaces newer routes.
  // An empty sports list still answers which sports exist.
  const latest = useRef(0)
  const load = useCallback(() => {
    const id = ++latest.current
    setLoadError(null)
    setTapped([])
    api.get<MapData>(`/map${qs({ sports: sportsKey ?? undefined, since, until })}`).then(
      (result) => {
        if (id !== latest.current) return
        setAvailable(result.available)
        setData(result)
      },
      (error: Error) => id === latest.current && setLoadError(error),
    )
  }, [sportsKey, since, until])
  useEffect(load, [load])

  const select = (next: string[]) => setSports(mapSportsChoice(next, available ?? []))
  const toggle = (sport: string) =>
    select(selected.includes(sport) ? selected.filter((s) => s !== sport) : (available ?? []).filter((s) => s === sport || selected.includes(s)))

  const spec = useMemo((): MapSpec => {
    const routes = selected.length ? data?.routes ?? [] : []
    return {
      lines: routes.map((r) => ({ coords: r.coords, color: sportColor(activitySport(r), '#6b7280'), weight: 3, opacity: 0.75, id: r.id })),
      heat: mode === 'heat',
      pinSmall: true,
      // Open on the area of the latest activity; a button zooms out to every route
      focus: recentArea(routes),
      focusMaxZoom: RECENT_AREA_MAX_ZOOM,
      // A filter change keeps the map where it is
      keepView: true,
    }
  }, [data, selected, mode])
  const byId = useMemo(() => new Map((data?.routes ?? []).map((r) => [r.id, r])), [data])

  if (loadError && !available) return <LoadFailed message={loadErrorText('The map', loadError)} onRetry={load} />
  if (!available) return <Loading />
  let summary = 'No activity types selected.'
  if (selected.length && data) {
    const parts = [`${data.counts.drawn} of ${data.counts.total} activities drawn`]
    if (data.counts.without_gps) parts.push(`${data.counts.without_gps} have no GPS data`)
    parts.push(mode === 'heat' ? 'brighter roads were travelled more often; tap one for its activities' : 'tap a route for its activities')
    summary = data.counts.drawn === 0 ? 'No routes in this period.' : parts.join(' · ')
  }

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

      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Select label="Period" value={period} options={MAP_PERIODS} onChange={setPeriod} style={{ flex: 1 }} />
        <Toggle<MapMode> value={mode} options={MODES} onChange={setMode} />
      </View>
      {period === 'custom' && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <DateField label="From" value={from} onChange={setFrom} optional style={{ flex: 1 }} />
          <DateField label="To" value={to} onChange={setTo} optional style={{ flex: 1 }} />
        </View>
      )}

      {!available.length ? (
        <Caption>No activities with GPS data yet.</Caption>
      ) : (
        // Stays mounted with no sports selected, so the map keeps its place
        <View style={{ flex: 1 }}>
          <LeafletView spec={spec} height="100%" label="Map of all activities; tap a route to list the activities under it. They are also listed on the Activities tab." onTap={(ids) => setTapped(ids.map((id) => byId.get(id)).filter((r): r is MapRoute => !!r))} />
        </View>
      )}
      {loadError && available ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T style={{ flex: 1, fontSize: 12, color: c.negative }}>{loadErrorText('The map', loadError)}</T>
          <Button title="Try again" variant="text" onPress={load} />
        </View>
      ) : (
        <Caption>{summary}</Caption>
      )}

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
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: sportColor(activitySport(r), '#6b7280') }} />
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
