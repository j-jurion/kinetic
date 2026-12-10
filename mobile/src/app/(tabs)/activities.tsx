import { useEffect, useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { byMonth, hours, km, monthSummary, monthTitle, parseDayKey, periodLabel } from '@kinetic/shared/activities/activityList'
import type { Activity } from '@kinetic/shared/core/types'
import { ActivityEditSheet, UploadSheet } from '../../components/ActivitySheets'
import { ActivityCard } from '../../components/ActivityCard'
import {
  Button,
  Empty,
  FilterRow,
  LoadFailed,
  Loading,
  PageHeader,
  RemovableChip,
  Screen,
  SearchField,
  SportSelect,
  Stat,
  StatGrid,
  T,
  YearSelect,
  loadErrorText,
} from '../../components/ui'
import { usePagedActivities } from '../../lib/usePagedActivities'

type Params = { from?: string; to?: string; sport?: string }

export default function ActivitiesScreen() {
  // A chart point links here with ?from=…&to=… (a week or a day) and optionally ?sport=…
  const params = useLocalSearchParams<Params>()
  const since = parseDayKey(params.from)
  const until = parseDayKey(params.to)
  const clearPeriod = () => router.setParams({ from: undefined, to: undefined })
  const [sport, setSport] = useState(params.sport ?? '')
  // Each chart link brings its own sport (or none)
  useEffect(() => {
    if (params.from || params.to) setSport(params.sport ?? '')
  }, [params.from, params.to, params.sport])
  const [year, setYear] = useState<number | null>(null)
  // What is typed shows at once; the list follows once typing pauses
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])
  const [editing, setEditing] = useState<Activity | null | undefined>(undefined)
  const [uploading, setUploading] = useState(false)
  // A page at a time, with the totals of every activity the filters list
  const { activities, totals: summary, hasMore, loadingMore, error, loadMore, reload } = usePagedActivities({ sport, year, since, until, search: query })
  const months = useMemo(() => (activities ? byMonth(activities) : []), [activities])
  const filtered = !!(since || until || query)

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Training log" title="Activities" subtitle="Every session you've logged, newest first.">
        <SearchField value={search} onChange={setSearch} />
        <FilterRow>
          <SportSelect value={sport} onChange={setSport} />
          <YearSelect value={year} onChange={setYear} />
        </FilterRow>
        <FilterRow>
          <View style={{ flex: 1 }}>
            <Button title="Upload files" icon="upload_file" variant="outlined" onPress={() => setUploading(true)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Add manual" icon="add" onPress={() => setEditing(null)} />
          </View>
        </FilterRow>
      </PageHeader>

      {(since || until) && (
        <RemovableChip
          icon="date_range"
          label={periodLabel(since, until)}
          onRemove={clearPeriod}
          removeLabel={`Showing ${periodLabel(since, until)}; remove to show all dates`}
        />
      )}

      {error && !activities && <LoadFailed page={false} message={loadErrorText('Activities', error)} onRetry={reload} />}
      {!error && !activities && <Loading />}

      {summary && summary.count > 0 && (
        <StatGrid>
          <Stat label="Activities" value={summary.count.toLocaleString('en')} />
          <Stat label="Distance" value={km(summary.meters)} />
          <Stat label="Moving time" value={hours(summary.seconds)} />
          <Stat label="Climbing" value={`${Math.round(summary.climb).toLocaleString('en')} m`} />
        </StatGrid>
      )}

      {activities && activities.length === 0 && (
        <Empty icon={filtered ? 'search_off' : 'directions_run'}>
          {filtered ? 'No activities match these filters.' : 'No activities yet. Upload a .fit, .gpx or .tcx file, or add one manually.'}
        </Empty>
      )}

      {months.map(([key, group]) => (
        <View key={key} style={{ gap: 8 }}>
          <View style={styles.month}>
            <T style={{ fontWeight: '700' }}>{monthTitle(key)}</T>
            <T muted style={{ fontSize: 12 }}>{monthSummary(group)}</T>
          </View>
          {group.map((a) => (
            <ActivityCard key={a.id} a={a} />
          ))}
        </View>
      ))}

      {hasMore && <Button title={loadingMore ? 'Loading…' : 'Load more'} variant="outlined" busy={loadingMore} onPress={loadMore} />}

      <ActivityEditSheet visible={editing !== undefined} activity={editing ?? null} onClose={() => setEditing(undefined)} onSaved={reload} />
      <UploadSheet
        visible={uploading}
        onClose={() => {
          setUploading(false)
          reload()
        }}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6, gap: 8, flexWrap: 'wrap' },
})
