import { useState } from 'react'
import { router } from 'expo-router'
import { ActivityIndicator } from 'react-native'
import { gearKm } from '@kinetic/shared/activities/gear'
import type { Gear } from '@kinetic/shared/core/types'
import { GearFormSheet, GearSummary } from '../../components/GearSheets'
import { Button, Card, Empty, LoadFailed, PageHeader, Screen, SectionHeading, loadErrorText } from '../../components/ui'
import { useApi } from '../../lib/useApi'

/** Shoes, bikes and other gear, with how far each has gone. */
export default function GearScreen() {
  const { data: gear, error, reload } = useApi<Gear[]>('/gear')
  const [adding, setAdding] = useState(false)

  if (error && !gear) return <LoadFailed message={loadErrorText('Your gear', error)} onRetry={reload} />
  const active = gear?.filter((g) => !g.retired) ?? []
  const retired = gear?.filter((g) => g.retired) ?? []
  const card = (g: Gear) => (
    <Card key={g.id} onPress={() => router.push(`/gear/${g.id}`)} label={`${g.name}, ${gearKm(g.distance_meters)}`} hint="Opens its activities">
      <GearSummary gear={g} />
    </Card>
  )

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Equipment" title="Gear" subtitle="Your shoes, bikes and other gear, and how far they have gone.">
        <Button title="Add gear" icon="add" onPress={() => setAdding(true)} />
      </PageHeader>
      {gear === null && <ActivityIndicator />}
      {gear?.length === 0 && (
        <Empty icon="backpack">No gear yet. Add your shoes or bike, or import a Strava export or sync Garmin to bring in the gear of your activities.</Empty>
      )}
      {active.map(card)}
      {retired.length > 0 && <SectionHeading icon="inventory_2" title="Retired" />}
      {retired.map(card)}
      <GearFormSheet gear={adding ? {} : null} onClose={() => setAdding(false)} onSaved={reload} />
    </Screen>
  )
}
