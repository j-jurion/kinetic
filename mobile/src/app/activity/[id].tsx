import { useCallback, useEffect, useMemo, useState } from 'react'
import { Stack, router, useLocalSearchParams, type Href } from 'expo-router'
import { Linking, Pressable, StyleSheet, View } from 'react-native'
import {
  activitySport,
  MEDAL_COLORS,
  cadenceUnit,
  distanceLabel,
  distanceSlug,
  filteredUrl,
  formatDate,
  formatDistance,
  formatDuration,
  formatPace,
  ordinal,
  sportColor,
  sportLabel,
  stepsPerMinute,
} from '@kinetic/shared/format/format'
import { rankItems } from '@kinetic/shared/format/forms'
import { routeLegs } from '@kinetic/shared/training/performance'
import { accountLabel } from '@kinetic/shared/activities/friends'
import type { Activity, ActivityDetail, ActivityStreams, Friend, RaceResult } from '@kinetic/shared/core/types'
import { ActivityCharts } from '../../components/ActivityCharts'
import { ActivityEditSheet, confirmDelete } from '../../components/ActivitySheets'
import { FriendAvatar } from '../../components/FriendAvatar'
import { FriendPicker } from '../../components/FriendPicker'
import { Medal, SportIcon } from '../../components/Icon'
import { useNotify } from '../../components/Notify'
import { ActivityBreakdown } from '../../components/RaceBreakdown'
import { ActivityBadgeChips } from '../../components/ActivityBadges'
import { ActivityPlanChips } from '../../components/goals/PlanHooks'
import { RaceResultSheet } from '../../components/RaceResultSheet'
import { RouteMap } from '../../components/RouteMap'
import { Table } from '../../components/Table'
import { Button, Caption, Card, CardTitle, Empty, IconButton, KindChip, Loading, Screen, Stat, StatGrid, T, useColors } from '../../components/ui'
import { useTextColor } from '../../lib/theme'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'

function RaceResultCard({ result, onEdit, onDelete }: { result: RaceResult | null; onEdit: () => void; onDelete: () => void }) {
  const c = useColors()
  return (
    <Card>
      <CardTitle
        right={
          result ? (
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon="edit" onPress={onEdit} label="Edit race result" />
              <IconButton icon="delete" color={c.negative} onPress={onDelete} label="Delete race result" />
            </View>
          ) : (
            <Button title="Add result" icon="add" variant="text" onPress={onEdit} />
          )
        }
      >
        Race result
      </CardTitle>
      {!result ? (
        <Caption>No official results yet. Add a finish time, rankings and race splits.</Caption>
      ) : (
        <>
          <View style={[styles.hero, { backgroundColor: 'rgba(20, 184, 166, 0.12)' }]}>
            <T muted style={{ fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>OFFICIAL FINISH</T>
            <T style={{ fontSize: 30, fontWeight: '800' }}>
              {result.official_time_seconds ? formatDuration(result.official_time_seconds) : 'Result recorded'}
            </T>
            {(result.bib_number || result.age_group) && (
              <T muted>{[result.bib_number ? `Bib #${result.bib_number}` : '', result.age_group ?? ''].filter(Boolean).join(' · ')}</T>
            )}
          </View>
          {rankItems(result).length > 0 && (
            <StatGrid>
              {rankItems(result).map(([label, rank, total]) => (
                <Stat
                  key={label}
                  label={label}
                  value={
                    <>
                      {ordinal(rank)} {MEDAL_COLORS[rank] ? <Medal rank={rank} size={18} /> : null}
                    </>
                  }
                  hint={total ? `of ${total} · top ${Math.round((rank / total) * 100)}%` : undefined}
                />
              ))}
            </StatGrid>
          )}
          {result.splits.length > 0 && (
            <Table
              rows={result.splits.map((s, i) => ({ ...s, index: i + 1 }))}
              rowKey={(s) => s.index}
              columns={[
                { label: '#', width: 30, render: (s) => String(s.index) },
                { label: 'Split', width: 110, render: (s) => s.label },
                { label: 'Time', width: 80, align: 'right', render: (s) => (s.duration_seconds ? formatDuration(s.duration_seconds) : '–') },
                { label: 'Rank', width: 60, align: 'right', render: (s) => (s.rank && MEDAL_COLORS[s.rank] ? <Medal rank={s.rank} /> : s.rank ? ordinal(s.rank) : '–') },
              ]}
            />
          )}
          {result.results_url && <Button title="Official results" icon="link" variant="text" onPress={() => Linking.openURL(result.results_url!)} />}
          {result.notes && <Caption>{result.notes}</Caption>}
        </>
      )}
    </Card>
  )
}

/** The friends of an activity; on a multisport leg they are shown only, and edited on the event. */
function FriendsCard({
  activityId,
  current,
  editable,
  onChange,
}: {
  activityId: number
  current: Friend[]
  editable: boolean
  onChange: () => void
}) {
  const c = useColors()
  const notify = useNotify()
  const { data: all, reload } = useApi<Friend[]>('/friends')
  const [adding, setAdding] = useState(false)

  const run = async (request: Promise<unknown>) => {
    try {
      await request
    } catch (error) {
      notify(`Failed to update friends: ${(error as Error).message}`, 'error')
    }
    onChange()
  }
  const add = (friend: Friend) => run(api.put(`/activities/${activityId}/friends/${friend.id}`))
  const remove = (friend: Friend) => run(api.delete(`/activities/${activityId}/friends/${friend.id}`))

  return (
    <Card>
      <CardTitle right={editable ? <IconButton icon={adding ? 'expand_less' : 'person_add'} color={c.primaryText} onPress={() => setAdding((a) => !a)} label={adding ? 'Stop adding friends' : 'Add a friend'} /> : undefined}>
        Friends
      </CardTitle>
      {current.map((f) => (
        <Pressable
          key={f.id}
          onPress={() => router.push(`/friends/${f.id}`)}
          accessibilityRole="link"
          style={({ pressed }) => [styles.friend, { borderColor: c.cardBorder, backgroundColor: pressed ? c.soft : c.card }]}
        >
          <FriendAvatar name={f.name} size={32} />
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '600' }} numberOfLines={1}>{f.name}</T>
            <T style={{ fontSize: 12, color: f.username ? c.primaryText : c.muted }} numberOfLines={1}>{accountLabel(f)}</T>
          </View>
          {editable && <IconButton icon="close" size={18} onPress={() => remove(f)} label={`Remove ${f.name}`} />}
        </Pressable>
      ))}
      {!editable && (
        <Caption>{current.length ? 'Friends are added and removed on the main activity.' : 'No friends yet. Add them on the main activity.'}</Caption>
      )}
      {editable && current.length === 0 && !adding && <Caption>Who did you do this with? Tap + to tag a friend.</Caption>}
      {editable && adding && (
        <FriendPicker
          friends={all ?? []}
          selected={current.map((f) => f.id)}
          hideSelected
          onToggle={add}
          onCreated={(friend) => {
            reload()
            add(friend)
          }}
        />
      )}
    </Card>
  )
}

export default function ActivityScreen() {
  const c = useColors()
  const textColor = useTextColor()
  const notify = useNotify()
  const activityId = Number(useLocalSearchParams<{ id: string }>().id)
  const [editing, setEditing] = useState(false)
  const [raceSheet, setRaceSheet] = useState(false)
  const { data: detail, error, reload } = useApi<ActivityDetail>(`/activities/${activityId}/detail`)

  // Per-second data for the map and the charts (null while loading)
  const [streams, setStreams] = useState<ActivityStreams | null>(null)
  useEffect(() => {
    let cancelled = false
    setStreams(null)
    api.get<ActivityStreams>(`/activities/${activityId}/streams`).then(
      (s) => !cancelled && setStreams(s),
      () => !cancelled && setStreams({ available: false }),
    )
    return () => {
      cancelled = true
    }
  }, [activityId])

  // A multisport event's route is coloured per leg, like its breakdown bar
  const legs = useMemo(
    () => (detail && detail.children.length >= 2 ? routeLegs(detail.activity.date, detail.children, sportLabel) : undefined),
    [detail],
  )

  const remove = useCallback(
    (a: Activity) => confirmDelete(a, () => (detail?.parent ? router.replace(`/activity/${detail.parent.id}`) : router.back()), notify),
    [detail, notify],
  )

  if (error) return <Empty icon="error_outline">Activity not found.</Empty>
  if (!detail) return <Loading />

  const a = detail.activity
  const sport = a.sport
  const shownSport = activitySport(a)
  const dist = a.distance_meters
  const dur = a.duration_seconds

  return (
    <Screen onRefresh={reload}>
      <Stack.Screen
        options={{
          title: a.name,
          headerRight: () => (
            <View style={{ flexDirection: 'row' }}>
              <IconButton icon="edit" color={c.primaryText} onPress={() => setEditing(true)} label="Edit activity" />
              <IconButton icon="delete" color={c.negative} onPress={() => remove(a)} label="Delete activity" />
            </View>
          ),
        }}
      />

      <Card style={{ borderLeftWidth: 3, borderLeftColor: sportColor(shownSport, '#6b7280') }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <SportIcon sport={shownSport} size={32} />
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <T style={{ fontSize: 20, fontWeight: '800', flexShrink: 1 }}>{a.name}</T>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <T muted style={{ fontSize: 12 }}>{formatDate(a.date)}</T>
              <KindChip activity={a} />
              <T muted style={{ fontSize: 12 }}>{sportLabel(shownSport)}</T>
            </View>
            <ActivityBadgeChips badges={detail.badges} />
            <ActivityPlanChips activityId={activityId} />
          </View>
        </View>
        <StatGrid>
          {!!dist && <Stat label="Distance" value={formatDistance(dist, sport)} />}
          <Stat label="Duration" value={formatDuration(dur)} />
          {!!dist && !!dur && <Stat label="Pace" value={formatPace(dist, dur, sport)} />}
          {!!a.avg_heart_rate && <Stat label="Avg HR" value={`${a.avg_heart_rate} bpm`} color="#ef4444" />}
          {!!a.max_heart_rate && <Stat label="Max HR" value={`${a.max_heart_rate} bpm`} color="#ef4444" />}
          {!!a.elevation_gain_meters && <Stat label="Elevation" value={`${a.elevation_gain_meters.toFixed(0)} m`} color="#10b981" />}
          {!!a.calories && <Stat label="Calories" value={`${a.calories} kcal`} color="#f59e0b" />}
          {!!a.avg_cadence && <Stat label="Cadence" value={`${stepsPerMinute(a.avg_cadence, sport)} ${cadenceUnit(sport)}`} color="#8b5cf6" />}
          {!!a.avg_power && <Stat label="Power" value={`${a.avg_power} W`} color="#3b82f6" />}
        </StatGrid>
      </Card>

      {detail.parent && (
        <Button title={`Back to ${detail.parent.name || 'Triathlon'}`} icon="arrow_back" variant="text" onPress={() => router.push(`/activity/${detail.parent!.id}`)} />
      )}
      {detail.children.length > 0 && (
        <Card>
          <CardTitle>Sub-activities</CardTitle>
          {detail.children.map((child) => {
            const color = sportColor(activitySport(child), '#6b7280')
            const parts = [child.name || sportLabel(activitySport(child))]
            if (child.distance_meters) parts.push(formatDistance(child.distance_meters, child.sport))
            if (child.duration_seconds) parts.push(formatDuration(child.duration_seconds))
            return (
              <Pressable
                key={child.id}
                onPress={() => router.push(`/activity/${child.id}`)}
                accessibilityRole="link"
                style={[styles.child, { borderColor: color }]}
              >
                <SportIcon sport={activitySport(child)} size={20} color={color} />
                <T style={{ color: textColor(color), fontWeight: '600', flex: 1 }}>{parts.join(' · ')}</T>
              </Pressable>
            )
          })}
        </Card>
      )}
      {detail.children.length >= 2 && <ActivityBreakdown activity={a} raceResult={detail.race_result} />}

      {/* The race tag enables race results */}
      {a.kind === 'race' && (
        <RaceResultCard
          result={detail.race_result}
          onEdit={() => setRaceSheet(true)}
          onDelete={async () => {
            await api.delete(`/activities/${activityId}/race-result`)
            reload()
          }}
        />
      )}

      {a.has_route && <RouteMap activityId={activityId} sport={sport} streams={streams} legs={legs} />}

      <ActivityCharts activity={a} laps={detail.laps} streams={streams} />

      {a.notes && (
        <Card>
          <CardTitle>Notes</CardTitle>
          <T>{a.notes}</T>
        </Card>
      )}

      {detail.laps.length > 0 && (
        <Card>
          <CardTitle>Laps</CardTitle>
          <Table
            rows={detail.laps}
            rowKey={(lap) => lap.lap_number}
            columns={[
              { label: '#', width: 30, render: (lap) => String(lap.lap_number) },
              { label: 'Time', width: 70, align: 'right', render: (lap) => (lap.duration_seconds ? formatDuration(lap.duration_seconds) : '–') },
              { label: 'Dist', width: 72, align: 'right', render: (lap) => (lap.distance_meters ? formatDistance(lap.distance_meters, sport) : '–') },
              {
                label: 'Pace',
                width: 84,
                align: 'right',
                render: (lap) => (lap.distance_meters && lap.duration_seconds ? formatPace(lap.distance_meters, lap.duration_seconds, sport) : '–'),
              },
              { label: 'Avg HR', width: 60, align: 'right', render: (lap) => String(lap.avg_heart_rate ?? '–') },
              { label: 'Elev', width: 56, align: 'right', render: (lap) => (lap.elevation_gain ? `${lap.elevation_gain.toFixed(0)} m` : '–') },
            ]}
          />
        </Card>
      )}

      {detail.best_efforts.length > 0 && (
        <Card>
          <CardTitle>Best efforts</CardTitle>
          <StatGrid>
            {detail.best_efforts.map((be) => (
              <Stat
                key={be.id}
                label={distanceLabel(be.distance_meters, be.sport)}
                // The rank is all-time within the effort's own sport, so the list opens on that sport and every year
                onPress={() => router.push(filteredUrl(`/best-efforts/${distanceSlug(be.distance_meters)}`, be.sport) as Href)}
                value={
                  <>
                    {formatDuration(be.duration_seconds)} {MEDAL_COLORS[be.rank] ? <Medal rank={be.rank} size={18} icon="rewarded_ads" /> : null}
                  </>
                }
                hint={`All-time #${be.rank}${be.distance_meters && be.duration_seconds ? ` · ${formatPace(be.distance_meters, be.duration_seconds, sport)}` : ''}`}
              />
            ))}
          </StatGrid>
        </Card>
      )}

      <FriendsCard activityId={activityId} current={detail.friends} editable={!a.parent_id} onChange={reload} />

      <ActivityEditSheet visible={editing} activity={a} onClose={() => setEditing(false)} onSaved={reload} />
      <RaceResultSheet
        visible={raceSheet}
        activityId={activityId}
        sport={sport}
        existing={detail.race_result}
        onClose={() => setRaceSheet(false)}
        onSaved={reload}
      />
    </Screen>
  )
}

const styles = StyleSheet.create({
  hero: { borderRadius: 12, padding: 14, gap: 2 },
  friend: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingVertical: 8, paddingLeft: 8, paddingRight: 4 },
  child: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 10, padding: 10 },
})
