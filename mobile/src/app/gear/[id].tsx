import { useMemo, useState } from 'react'
import { Stack, router, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { byMonth, hours, monthSummary, monthTitle } from '@kinetic/shared/activities/activityList'
import { qs } from '@kinetic/shared/core/api'
import { formatDate } from '@kinetic/shared/format/format'
import { brandModel, defaultForLabel, gearKindLabel, gearKm } from '@kinetic/shared/activities/gear'
import type { ActivityRow, Gear } from '@kinetic/shared/core/types'
import { ActivityCard } from '../../components/ActivityCard'
import { GearBadge, GearFormSheet, WearBar, confirmRemoveGear } from '../../components/GearSheets'
import { useNotify } from '../../components/Notify'
import { Button, Caption, Card, Empty, IconButton, LoadFailed, Loading, Screen, SectionHeading, Stat, StatGrid, T, loadErrorText, useColors } from '../../components/ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'

/** One piece of gear: its distance, wear and the activities done with it. */
export default function GearDetailScreen() {
  const c = useColors()
  const notify = useNotify()
  const gearId = Number(useLocalSearchParams<{ id: string }>().id)
  const { data: gear, error, reload: reloadGear } = useApi<Gear>(`/gear/${gearId}`)
  const { data: activities, reload: reloadActivities } = useApi<ActivityRow[]>(`/activities${qs({ gear: gearId })}`)
  const [editing, setEditing] = useState(false)
  const months = useMemo(() => (activities ? byMonth(activities) : []), [activities])

  const reload = () => {
    reloadGear()
    reloadActivities()
  }

  if (error && !gear) {
    if ((error as Error & { status?: number }).status === 404) {
      return <Screen><Empty icon="backpack">This gear no longer exists.</Empty></Screen>
    }
    return <LoadFailed message={loadErrorText('This gear', error)} onRetry={reload} />
  }
  if (!gear) return <Loading />

  const retire = async () => {
    try {
      await api.patch(`/gear/${gear.id}`, { retired: !gear.retired })
      notify(gear.retired ? `${gear.name} back in use` : `${gear.name} retired`, 'success')
      reloadGear()
    } catch (e) {
      notify(`Failed to save: ${(e as Error).message}`, 'error')
    }
  }
  const subtitle = [gearKindLabel(gear.kind), brandModel(gear), gear.retired ? 'Retired' : defaultForLabel(gear)].filter(Boolean).join(' · ')

  return (
    <Screen onRefresh={reload}>
      <Stack.Screen options={{ title: gear.name }} />
      <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <GearBadge gear={gear} size={30} />
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontSize: 22, fontWeight: '800' }} numberOfLines={1}>{gear.name}</T>
          <T muted style={{ fontSize: 13 }}>{subtitle}</T>
        </View>
        <IconButton icon="edit" onPress={() => setEditing(true)} label={`Edit ${gear.name}`} />
        <IconButton icon="delete" color={c.negative} onPress={() => confirmRemoveGear(gear, () => router.back(), notify)} label={`Remove ${gear.name}`} />
      </Card>
      <Button title={gear.retired ? 'Back in use' : 'Retire'} icon={gear.retired ? 'unarchive' : 'inventory_2'} variant="outlined" onPress={retire} />

      <StatGrid>
        <Stat label="Distance" value={gearKm(gear.distance_meters)} />
        <Stat label="Activities" value={gear.activity_count.toLocaleString('en')} />
        <Stat label="Time" value={hours(gear.duration_seconds)} />
        <Stat label="Climbing" value={`${Math.round(gear.elevation_gain_meters).toLocaleString('en')} m`} />
        <Stat label="First used" value={formatDate(gear.first_used) || '—'} />
        <Stat label="Last used" value={formatDate(gear.last_used) || '—'} />
      </StatGrid>
      {gear.max_distance_meters ? (
        <Card>
          <T muted style={{ fontSize: 11, fontWeight: '700' }}>WEAR · REPLACE AFTER {gearKm(gear.max_distance_meters).toUpperCase()}</T>
          <WearBar gear={gear} />
        </Card>
      ) : null}
      {gear.start_distance_meters > 0 && <Caption>Includes {gearKm(gear.start_distance_meters)} done before Kinetic tracked it.</Caption>}
      {gear.notes && <Card><T>{gear.notes}</T></Card>}

      <SectionHeading icon="history" title="Activities" />
      {activities?.length === 0 && <Empty icon="backpack">No activities with {gear.name} yet. Pick it when you edit an activity.</Empty>}
      {months.map(([key, group]) => (
        <View key={key} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
            <T style={{ fontWeight: '700' }}>{monthTitle(key)}</T>
            <T muted style={{ fontSize: 12 }}>{monthSummary(group)}</T>
          </View>
          {group.map((a) => <ActivityCard key={a.id} a={a} />)}
        </View>
      ))}

      <GearFormSheet gear={editing ? gear : null} onClose={() => setEditing(false)} onSaved={reloadGear} />
    </Screen>
  )
}
