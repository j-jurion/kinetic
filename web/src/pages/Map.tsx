import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, TextField } from '@mui/material'
import { api } from '../lib/api'
import { sportColor, sportLabel } from '@kinetic/shared/format'
import { MAP_PERIODS, mapStateParams, parseMapState, periodRange } from '@kinetic/shared/mapView'
import type { MapPeriod, MapState } from '@kinetic/shared/mapView'
import type { MapData } from '@kinetic/shared/types'
import { BASE_LAYER_OPTIONS, resolveBaseLayer, saveBaseLayer, savedBaseLayer } from '../lib/baseLayers'
import type { BaseLayerKey } from '../lib/baseLayers'
import { useLatestRequest } from '../lib/useLatestRequest'
import { useDarkMode } from '../theme'
import { ActivitiesMap } from '../components/ActivitiesMap'
import type { MapAt } from '../components/ActivitiesMap'
import { FilterChip } from '../components/FilterChip'
import { LoadFailed, SelectField } from '../components/fields'
import { Icon, SportIcon } from '../components/icons'
import { PageHeader } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import { Toggle } from '../components/performance/Toggle'

function loadError(error: { message?: string }): string {
  return `The map could not be loaded${error.message ? `: ${error.message}` : ''}.`
}

export function MapPage() {
  const { dark } = useDarkMode()
  // Filters and the map's position live in the address, so a reload or the back button
  // returns to the same view
  const [params, setParams] = useSearchParams()
  const state = parseMapState(params)
  const update = useCallback(
    (change: Partial<MapState>) => setParams((prev) => mapStateParams({ ...parseMapState(prev), ...change }), { replace: true }),
    [setParams],
  )
  // Read once: the map opens there, and keeps its own position afterwards
  const [initialAt] = useState(state.at)
  const [baseLayer, setBaseLayer] = useState<BaseLayerKey>(savedBaseLayer)

  const [available, setAvailable] = useState<string[] | null>(null)
  const [data, setData] = useState<MapData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useLatestRequest()
  const lastData = useRef<MapData | null>(null)

  const selected = state.sports ?? available ?? []
  const { since, until } = periodRange(state)
  const sportsKey = state.sports?.join(',') ?? null

  // Each change supersedes the previous request, so a slow response for an earlier selection can
  // never replace the routes shown now. An empty sports list still answers which sports exist.
  const load = useCallback(() => {
    setError(null)
    const query = new URLSearchParams()
    if (sportsKey !== null) query.set('sports', sportsKey)
    if (since) query.set('since', since)
    if (until) query.set('until', until)
    const search = query.toString()
    latest(
      api.get<MapData>(`/map${search ? `?${search}` : ''}`).then(
        (result) => result,
        (failure: Error) => failure,
      ),
      (result) => {
        if (result instanceof Error) return setError(loadError(result))
        setAvailable(result.available)
        setData(result)
      },
    )
  }, [latest, sportsKey, since, until])
  useEffect(load, [load])

  const onMove = useCallback((at: MapAt) => update({ at }), [update])

  if (error && !available) return <LoadFailed message={error} onRetry={load} />
  if (!available) return <PageLoading />
  // The last routes loaded; while new ones load, or with no sports selected, the map stays on screen
  const shown = data ?? lastData.current
  if (data) lastData.current = data

  // Every sport selected is the default, and is left out of the address
  const selectSports = (next: string[]) => update({ sports: next.length === available.length ? null : next })
  const toggle = (sport: string) =>
    selectSports(selected.includes(sport) ? selected.filter((s) => s !== sport) : available.filter((s) => s === sport || selected.includes(s)))
  const pickBaseLayer = (key: BaseLayerKey) => {
    setBaseLayer(key)
    saveBaseLayer(key)
  }

  let summary = 'No activity types selected.'
  if (selected.length && data) {
    const parts = [`${data.counts.drawn} of ${data.counts.total} activities drawn`]
    if (data.counts.without_gps) parts.push(`${data.counts.without_gps} have no GPS data`)
    parts.push(
      state.mode === 'heat'
        ? 'brighter roads were travelled more often; hover one for its activities'
        : 'hover a route for its stats; overlapping routes are listed together',
    )
    summary = parts.join(' · ')
  }

  return (
    <>
      <PageHeader icon="map" kicker="Where you've been" title="Map" subtitle="Every route you've recorded, coloured by sport." />

      <div className="card w-full map-toolbar">
        <div className="map-toolbar-row">
          <span className="card-label">Sports</span>
          <div className="row items-center gap-2 flex-wrap flex-1 map-sports">
            {available.map((sport) => {
              const color = sportColor(sport, '#6b7280')
              const on = selected.includes(sport)
              return (
                <FilterChip
                  key={sport}
                  label={sportLabel(sport)}
                  on={on}
                  color={color}
                  icon={<SportIcon sport={sport} size={16} color={color} />}
                  title={on ? `Hide ${sportLabel(sport)} routes` : `Show ${sportLabel(sport)} routes`}
                  onClick={() => toggle(sport)}
                />
              )
            })}
          </div>
          <div className="row items-center no-wrap gap-1">
            <Button size="small" onClick={() => selectSports(available)}>
              All
            </Button>
            <Button size="small" color="inherit" onClick={() => selectSports([])}>
              None
            </Button>
          </div>
        </div>
        <div className="map-toolbar-row">
          <SelectField
            label="Period"
            width={160}
            value={state.period}
            options={MAP_PERIODS}
            onChange={(period) => update({ period: period as MapPeriod })}
          />
          {state.period === 'custom' && (
            <>
              <TextField
                label="From"
                type="date"
                size="small"
                variant="outlined"
                className="filter-field"
                sx={{ width: 160 }}
                value={state.since}
                onChange={(e) => update({ since: e.target.value })}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: state.until || undefined } }}
              />
              <TextField
                label="To"
                type="date"
                size="small"
                variant="outlined"
                className="filter-field"
                sx={{ width: 160 }}
                value={state.until}
                onChange={(e) => update({ until: e.target.value })}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: state.since || undefined } }}
              />
            </>
          )}
          <div className="flex-1" />
          <div className="map-toolbar-row map-toolbar-view">
            <Toggle
              label="How routes are drawn"
              value={state.mode}
              options={[
                ['lines', 'Lines'],
                ['heat', 'Heatmap'],
              ]}
              onChange={(mode) => update({ mode })}
            />
            <SelectField
              label="Map style"
              width={200}
              value={baseLayer}
              options={BASE_LAYER_OPTIONS}
              onChange={(key) => pickBaseLayer(key as BaseLayerKey)}
            />
          </div>
        </div>
      </div>

      <div className="card w-full map-frame">
        {!available.length ? (
          <div className="text-grey-6 text-center w-full q-pa-xl">No activities with GPS data yet.</div>
        ) : (
          // The map stays mounted while the filter changes, so it keeps its place
          shown && (
            <ActivitiesMap
              routes={selected.length ? shown.routes : []}
              mode={state.mode}
              baseLayer={resolveBaseLayer(baseLayer, dark)}
              initialAt={initialAt}
              onMove={onMove}
            />
          )
        )}
        {available.length > 0 && !selected.length && (
          <div className="map-empty-note">Select at least one activity type to show routes.</div>
        )}
        {available.length > 0 && selected.length > 0 && data?.counts.drawn === 0 && (
          <div className="map-empty-note">No routes in this period.</div>
        )}
      </div>
      <div className="row items-center no-wrap gap-1 text-caption text-grey-6" style={{ marginTop: -8 }}>
        <Icon name={error ? 'error_outline' : 'info_outline'} size={15} />
        {error ? (
          <>
            <span className="text-negative">{error}</span>
            <Button size="small" onClick={load}>
              Try again
            </Button>
          </>
        ) : (
          <span>{summary}</span>
        )}
      </div>
    </>
  )
}
