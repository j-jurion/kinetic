import { useMemo, useState } from 'react'
import { router } from 'expo-router'
import { View } from 'react-native'
import { filterRaces } from '@kinetic/shared/activities/activityList'
import { activitySport, activityTag, formatDate, formatDistance, formatDuration, kindLabel } from '@kinetic/shared/format/format'
import { formatRank } from '@kinetic/shared/format/forms'
import { signedDuration } from '@kinetic/shared/goals/goals'
import type { RaceRow } from '@kinetic/shared/core/types'
import { Icon, SportIcon } from '../components/Icon'
import {
  Card,
  Caption,
  Empty,
  FilterRow,
  LoadFailed,
  Loading,
  PageHeader,
  Screen,
  SearchField,
  SportSelect,
  T,
  YearSelect,
  loadErrorText,
  useColors,
} from '../components/ui'
import { useApi } from '../lib/useApi'

export default function RacesScreen() {
  const { data: results, error, reload } = useApi<RaceRow[]>('/races')
  const c = useColors()
  const [sport, setSport] = useState('')
  const [year, setYear] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const shown = useMemo(() => (results ? filterRaces(results, { sport, year, search }) : null), [results, sport, year, search])

  if (error && !results) return <LoadFailed message={loadErrorText('Your race results', error)} onRetry={reload} />
  if (!results || !shown) return <Loading />
  return (
    <Screen onRefresh={reload}>
      <PageHeader
        kicker="Race results"
        title="Races"
        subtitle={`${results.length} ${results.length === 1 ? 'race' : 'races'} on record — official times, rankings and splits where entered, else the GPS results.`}
      >
        <SearchField value={search} onChange={setSearch} />
        <FilterRow>
          <SportSelect value={sport} onChange={setSport} />
          <YearSelect value={year} onChange={setYear} />
        </FilterRow>
      </PageHeader>
      {shown.length === 0 && (
        <Empty icon={results.length ? 'search_off' : 'emoji_events'}>
          {results.length ? 'No races match these filters.' : 'No races yet. Tag an activity as a race to see it here.'}
        </Empty>
      )}
      {shown.map((r) => {
        const a = r.activity
        const splitSummary = r.splits.map((s) => (s.duration_seconds ? `${s.label}: ${formatDuration(s.duration_seconds)}` : s.label)).join(' · ')
        const details = [r.bib_number ? `Bib ${r.bib_number}` : '', r.age_group ? `Age group ${r.age_group}` : '', splitSummary].filter(Boolean)
        const time = r.official_time_seconds ?? a.duration_seconds
        const target = r.goal?.target_seconds ?? null
        const margin = target !== null && time ? time - target : null
        // Without an official time the recorded (GPS) time stands in
        const metrics: [string, string | null][] = [
          ['Official time', r.official_time_seconds ? formatDuration(r.official_time_seconds) : null],
          ['GPS time', !r.official_time_seconds && a.duration_seconds ? formatDuration(a.duration_seconds) : null],
          ['Distance', !r.has_result && a.distance_meters ? formatDistance(a.distance_meters, a.sport) : null],
          ['Target', target !== null ? formatDuration(target) : null],
          ['Overall', formatRank(r.overall_rank, r.overall_total)],
          ['Gender', formatRank(r.gender_rank, r.gender_total)],
          ['Age group rank', formatRank(r.age_group_rank, r.age_group_total)],
        ]
        return (
          <Card key={a.id} onPress={() => router.push(`/activity/${a.id}`)}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <SportIcon sport={activitySport(a)} size={28} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <T style={{ fontWeight: '600', flexShrink: 1 }}>{a.name}</T>
                  {r.parent_sport && <SportIcon sport={r.parent_sport} size={16} />}
                </View>
                <Caption>
                  {formatDate(a.date)} · {activityTag(a)?.label ?? kindLabel(a.kind)}
                </Caption>
                {details.length > 0 && <Caption>{details.join(' · ')}</Caption>}
                {!r.has_result && <Caption>No race result entered — GPS results</Caption>}
                {r.goal && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="sports_score" size={14} color={c.primary} />
                    <Caption>Goal: {r.goal.name}</Caption>
                    {margin !== null && (
                      <T style={{ fontSize: 12, fontWeight: '700', color: margin <= 0 ? c.positiveText : c.negative }}>{signedDuration(margin)}</T>
                    )}
                  </View>
                )}
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 18 }}>
              {metrics.map(
                ([label, value]) =>
                  value && (
                    <View key={label}>
                      <T style={{ fontWeight: '700' }}>{value}</T>
                      <Caption>{label}</Caption>
                    </View>
                  ),
              )}
            </View>
          </Card>
        )
      })}
    </Screen>
  )
}
