// Gear on the phone: the form to add or edit it, its card and wear bar, and the dropdown that
// picks the gear of an activity. The mobile versions of web/src/components/Gear*.tsx.
import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { SPORTS, sportLabel } from '@kinetic/shared/format/format'
import { DEFAULT_GEAR } from '@kinetic/shared/format/forms'
import {
  GEAR_KINDS,
  brandModel,
  defaultForLabel,
  gearChoices,
  gearForm,
  gearIcon,
  gearKm,
  gearPayload,
  gearUseLabel,
  wear,
  wearLabel,
  type GearFormValues,
} from '@kinetic/shared/activities/gear'
import type { Activity, Gear, GearKind } from '@kinetic/shared/core/types'
import { api } from '../lib/api'
import { Icon } from './Icon'
import { useNotify } from './Notify'
import { Caption, Field, FilterChip, FormSheet, Select, T, Toggle, useColors } from './ui'

const WEAR_COLORS = { ok: '#22c55e', warn: '#f59e0b', over: '#ef4444' }

/** How far the gear is through its replacement distance; nothing without one. */
export function WearBar({ gear }: { gear: Gear }) {
  const c = useColors()
  const w = wear(gear)
  if (!w) return null
  const label = wearLabel(gear) ?? ''
  const color = WEAR_COLORS[w.level]
  return (
    <View style={{ gap: 4 }} accessible accessibilityRole="progressbar" accessibilityLabel={`Wear: ${label}`}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(Math.min(w.fraction, 1) * 100) }}>
      <View style={{ height: 8, borderRadius: 999, backgroundColor: c.soft, overflow: 'hidden' }}>
        <View style={{ height: '100%', width: `${Math.min(w.fraction, 1) * 100}%`, borderRadius: 999, backgroundColor: color }} />
      </View>
      <T style={{ fontSize: 12, color: w.level === 'over' ? color : c.muted, fontWeight: w.level === 'over' ? '600' : '400' }}>{label}</T>
    </View>
  )
}

export function GearBadge({ gear, size = 24 }: { gear: Pick<Gear, 'kind'>; size?: number }) {
  const c = useColors()
  return (
    <View style={{ width: size + 20, height: size + 20, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.primarySoft }}>
      <Icon name={gearIcon(gear.kind)} size={size} color={c.primaryText} />
    </View>
  )
}

/** Name, brand and model, total distance, wear and use of one piece of gear. */
export function GearSummary({ gear }: { gear: Gear }) {
  const subtitle = brandModel(gear)
  const defaults = defaultForLabel(gear)
  return (
    <View style={{ gap: 8, opacity: gear.retired ? 0.75 : 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <GearBadge gear={gear} />
        <View style={{ flex: 1 }}>
          <T style={{ fontWeight: '700' }} numberOfLines={1}>{gear.name}</T>
          {!!subtitle && <Caption>{subtitle}</Caption>}
        </View>
        <T style={{ fontSize: 20, fontWeight: '800' }}>{gearKm(gear.distance_meters)}</T>
      </View>
      <WearBar gear={gear} />
      <Caption>
        {[gearUseLabel(gear), gear.retired ? 'Retired' : defaults].filter(Boolean).join(' · ')}
      </Caption>
    </View>
  )
}

/** Add gear (`{}`), or edit it: name, kind, brand and model, default sports, distances, retired. */
export function GearFormSheet({ gear, onClose, onSaved }: { gear: Partial<Gear> | null; onClose: () => void; onSaved: (gear: Gear) => void }) {
  const notify = useNotify()
  const c = useColors()
  const [form, setForm] = useState<GearFormValues>(() => gearForm(null))
  const [saving, setSaving] = useState(false)
  const isNew = !gear?.id

  useEffect(() => {
    if (gear) setForm(gearForm(gear))
  }, [gear])

  const set = <K extends keyof GearFormValues>(key: K) => (value: GearFormValues[K]) => setForm((f) => ({ ...f, [key]: value }))
  const setKind = (kind: GearKind) =>
    setForm((f) => (isNew ? { ...gearForm({ kind }), name: f.name, brand: f.brand, model: f.model, notes: f.notes } : { ...f, kind }))
  const toggleSport = (sport: string) =>
    setForm((f) => ({ ...f, sports: f.sports.includes(sport) ? f.sports.filter((s) => s !== sport) : [...f.sports, sport] }))

  const save = async () => {
    const result = gearPayload(form)
    if ('error' in result) return notify(result.error, 'warning')
    setSaving(true)
    try {
      const saved = isNew ? await api.post<Gear>('/gear', result.payload) : await api.patch<Gear>(`/gear/${gear?.id}`, result.payload)
      notify(isNew ? 'Gear added!' : 'Saved', 'success')
      onClose()
      onSaved(saved)
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormSheet visible={gear !== null} title={isNew ? 'Add gear' : 'Edit gear'} onClose={onClose} onSave={save} saveLabel={isNew ? 'Add' : 'Save'} busy={saving}>
      <Field label="Name" value={form.name} onChangeText={set('name')} autoFocus={isNew} />
      <Toggle value={form.kind} options={GEAR_KINDS.map(([kind, label]): [GearKind, string] => [kind, label])} onChange={setKind} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Field label="Brand" value={form.brand} onChangeText={set('brand')} style={{ flex: 1 }} />
        <Field label="Model" value={form.model} onChangeText={set('model')} style={{ flex: 1 }} />
      </View>
      <View style={{ gap: 6 }}>
        <T muted style={{ fontSize: 11, fontWeight: '600' }}>Default for (new activities of these sports get this gear)</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {SPORTS.map((s) => (
            <FilterChip key={s} label={sportLabel(s)} on={form.sports.includes(s)} color={c.primary} onPress={() => toggleSport(s)} />
          ))}
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Field label="Km before Kinetic" keyboardType="decimal-pad" value={form.startKm} onChangeText={set('startKm')} style={{ flex: 1 }} />
        <Field label="Replace after (km)" keyboardType="decimal-pad" value={form.maxKm} onChangeText={set('maxKm')} style={{ flex: 1 }} />
      </View>
      <Field label="Notes" value={form.notes} onChangeText={set('notes')} multiline />
      {!isNew && (
        <FilterChip label="Retired: no longer offered for new activities" on={form.retired} color={c.primary} onPress={() => set('retired')(!form.retired)} />
      )}
    </FormSheet>
  )
}

/** Asks for confirmation, then deletes the gear; its activities stay, without gear. */
export function confirmRemoveGear(gear: Gear, onRemoved: () => void, notify: ReturnType<typeof useNotify>) {
  const count = gear.activity_count
  Alert.alert(
    `Remove ${gear.name}?`,
    `${count ? `The ${count} ${count === 1 ? 'activity' : 'activities'} done with it are kept, without gear.` : 'No activities use it.'} To keep its history, retire it instead.`,
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.delete(`/gear/${gear.id}`)
            onRemoved()
          } catch (error) {
            notify(`Failed to remove: ${(error as Error).message}`, 'error')
          }
        },
      },
    ],
  )
}

/** A dropdown of gear for an activity of `sport`: a gear id, '' for none, or DEFAULT_GEAR. */
export function GearSelect({ gear, sport, value, onChange, withDefault = false, label = 'Gear' }: {
  gear: Gear[]
  sport: string
  value: string
  onChange: (value: string) => void
  withDefault?: boolean
  label?: string
}) {
  const options: [string, string][] = [
    ...(withDefault ? [[DEFAULT_GEAR, 'Default for the sport'] as [string, string]] : []),
    ['', 'No gear'],
    ...gearChoices(gear, sport, value ? Number(value) : null).map((g): [string, string] => [
      String(g.id),
      `${g.name} · ${gearKm(g.distance_meters)}${g.retired ? ' · retired' : ''}`,
    ]),
  ]
  return <Select label={label} value={value} options={options} onChange={onChange} />
}

/** The gear of an activity on its screen, with a dropdown to change it. */
export function ActivityGearCard({ activity, onChange }: { activity: Activity; onChange: () => void }) {
  const notify = useNotify()
  const c = useColors()
  const [gear, setGear] = useState<Gear[] | null>(null)

  useEffect(() => {
    api.get<Gear[]>('/gear').then(setGear, () => setGear([]))
  }, [activity.gear_id])

  if (!gear || (!gear.length && !activity.gear_id)) return null
  const current = gear.find((g) => g.id === activity.gear_id)

  const change = async (value: string) => {
    try {
      await api.patch(`/activities/${activity.id}`, { gear_id: value ? Number(value) : null })
      onChange()
    } catch (error) {
      notify(`Failed to change gear: ${(error as Error).message}`, 'error')
    }
  }

  return (
    <View style={{ gap: 8, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card }}>
      <T style={{ fontWeight: '700' }}>Gear</T>
      {current && (
        <Pressable
          onPress={() => router.push(`/gear/${current.id}`)}
          accessibilityRole="link"
          accessibilityLabel={`${current.name}, ${gearKm(current.distance_meters)} in total`}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: pressed ? 0.7 : 1 })}
        >
          <GearBadge gear={current} size={20} />
          <View style={{ flex: 1 }}>
            <T style={{ fontWeight: '600' }} numberOfLines={1}>{current.name}</T>
            <Caption>{gearKm(current.distance_meters)} in total{wearLabel(current) ? ` · ${wearLabel(current)}` : ''}</Caption>
          </View>
          <Icon name="chevron_right" size={22} color={c.muted} />
        </Pressable>
      )}
      <GearSelect gear={gear} sport={activity.sport} value={activity.gear_id ? String(activity.gear_id) : ''} onChange={change} label={current ? 'Change gear' : 'Gear'} />
    </View>
  )
}
