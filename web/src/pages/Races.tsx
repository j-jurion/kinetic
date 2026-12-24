import { ActivityBadges } from '../components/ActivityBadges'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { filterRaces } from '@kinetic/shared/activities/activityList'
import { activitySport, activityTag, formatDate, formatDistance, formatDuration, kindLabel } from '@kinetic/shared/format/format'
import { formatRank } from '@kinetic/shared/format/forms'
import { signedDuration } from '@kinetic/shared/goals/goals'
import type { RaceRow } from '@kinetic/shared/core/types'
import { EmptyCard, SearchField, SportSelect, YearSelect } from '../components/fields'
import { Icon, MultisportMarker, SportIcon } from '../components/icons'
import { PageHeader } from '../components/PageHeader'
import '../styles/goals.css'
import '../styles/races.css'
import { PageLoading } from '../components/PageLoading'
import { StickyFilters } from '../components/StickyFilters'

export function RacesPage() {
  const [results, setResults] = useState<RaceRow[] | null>(null)
  const [sport, setSport] = useState('')
  const [year, setYear] = useState<number | null>(null)
  const [search, setSearch] = useState('')
  const shown = useMemo(() => (results ? filterRaces(results, { sport, year, search }) : null), [results, sport, year, search])

  useEffect(() => {
    api.get<RaceRow[]>('/races').then(setResults)
  }, [])

  if (!results || !shown) return <PageLoading />

  const filterFields = (
    <>
      <SearchField value={search} onChange={setSearch} />
      <SportSelect value={sport} onChange={setSport} />
      <YearSelect value={year} onChange={setYear} />
    </>
  )

  return (
    <>
      <PageHeader
        variant="race"
        icon="flag"
        kicker="Race results"
        title="Races"
        subtitle={`${results.length} ${results.length === 1 ? 'race' : 'races'} on record — official times, rankings and splits where entered, else the GPS results.`}
      >
        {filterFields}
      </PageHeader>
      <StickyFilters icon="flag" title="Races">
        {filterFields}
      </StickyFilters>

      {shown.length === 0 ? (
        <EmptyCard icon={results.length ? 'search_off' : 'emoji_events'}>
          {results.length ? 'No races match these filters.' : 'No races yet. Tag an activity as a race to see it here.'}
        </EmptyCard>
      ) : (
        <div className="column w-full gap-0">
          {shown.map((r) => {
            const a = r.activity
            const splitSummary = r.splits
              .map((s) => (s.duration_seconds ? `${s.label}: ${formatDuration(s.duration_seconds)}` : s.label))
              .join(' · ')
            const details = [
              r.bib_number ? `Bib ${r.bib_number}` : '',
              r.age_group ? `Age group ${r.age_group}` : '',
              splitSummary,
            ].filter(Boolean)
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
              <div key={a.id} className="card w-full q-pa-sm q-mb-sm races-result-card">
                <Link to={`/activity/${a.id}`} className="row items-center no-wrap gap-3 w-full card-link">
                  <SportIcon sport={activitySport(a)} size={28} />
                  <div className="column gap-0 min-w-0">
                    <div className="row items-center no-wrap gap-1">
                      <span className="text-weight-medium text-body1">{a.name}</span>
                      <MultisportMarker parentSport={r.parent_sport} />
                      <ActivityBadges badges={a.badges} />
                    </div>
                    <div className="text-caption text-grey-6">
                      {formatDate(a.date)}&nbsp;&nbsp;·&nbsp;&nbsp;{activityTag(a)?.label ?? kindLabel(a.kind)}
                    </div>
                    {details.length > 0 && <div className="text-caption text-grey-6">{details.join(' · ')}</div>}
                    {!r.has_result && <div className="text-caption text-grey-6">No race result entered — GPS results</div>}
                    {r.goal && (
                      <div className="text-caption race-goal">
                        <Icon name="sports_score" size={14} className="text-primary" />
                        <span className="text-grey-6">Goal: {r.goal.name}</span>
                        {margin !== null && (
                          <span className={`text-weight-bold race-goal-margin--${margin <= 0 ? 'ahead' : 'behind'}`}>
                            {signedDuration(margin)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="row items-center no-wrap gap-6 text-right ml-auto activity-metrics">
                    {metrics.map(
                      ([label, value]) =>
                        value && (
                          <div key={label} className="column gap-0 items-end">
                            <div className="text-weight-medium">{value}</div>
                            <div className="text-caption text-grey-6">{label}</div>
                          </div>
                        ),
                    )}
                  </div>
                </Link>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
