// Adding, editing, deleting and uploading activities: the mobile versions of the web dialogs,
// sending the same payloads (packages/shared/src/format/forms.ts).
import { useEffect, useState } from 'react'
import { ActivityIndicator, Alert, View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { INTENSITIES, KINDS, SPORTS, kindLabel, sportLabel } from '@kinetic/shared/format/format'
import { DEFAULT_GEAR, activityForm, activityPayload } from '@kinetic/shared/format/forms'
import type { ActivityForm } from '@kinetic/shared/format/forms'
import type { Activity, Friend, Gear } from '@kinetic/shared/core/types'
import { ApiError } from '@kinetic/shared/core/api'
import { api } from '../lib/api'
import { importStravaActivities, importStravaGear, openStravaZip, type PickedFile } from '../lib/stravaExport'
import { FriendPicker } from './FriendPicker'
import { GearSelect } from './GearSheets'
import { Icon } from './Icon'
import { useNotify } from './Notify'
import { Button, Caption, Field, FormSheet, Select, T, useColors } from './ui'
import { DateField } from './DateField'

/** Add an activity by hand (activity null) or edit one. */
export function ActivityEditSheet({ visible, activity, onClose, onSaved }: {
  visible: boolean
  activity: Activity | null
  onClose: () => void
  onSaved: () => void
}) {
  const notify = useNotify()
  const [form, setForm] = useState<ActivityForm>(() => activityForm(null))
  const [friends, setFriends] = useState<Friend[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [gear, setGear] = useState<Gear[]>([])
  const [saving, setSaving] = useState(false)
  // A multisport leg takes its friends from the event: they are edited there
  const isLeg = !!activity?.parent_id

  useEffect(() => {
    if (!visible) return
    setForm(activityForm(activity))
    setSelected([])
    api.get<Friend[]>('/friends').then(setFriends, () => setFriends([]))
    api.get<Gear[]>('/gear').then(setGear, () => setGear([]))
    if (activity) {
      api.get<Friend[]>(`/activities/${activity.id}/friends`).then((list) => setSelected(list.map((f) => f.id)), () => setSelected([]))
    }
  }, [visible, activity])

  const set = (key: keyof ActivityForm) => (value: string) => setForm((f) => ({ ...f, [key]: value }))
  const save = async () => {
    const result = activityPayload(form, friends.length && !isLeg ? selected : null)
    if ('error' in result) {
      notify(result.error, 'error')
      return
    }
    setSaving(true)
    try {
      if (activity) await api.patch(`/activities/${activity.id}`, result.payload)
      else await api.post('/activities', result.payload)
      notify('Saved!', 'success')
      onClose()
      onSaved()
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const number = (label: string, key: keyof ActivityForm) => (
    <Field label={label} keyboardType="decimal-pad" value={form[key]} onChangeText={set(key)} style={{ flex: 1 }} />
  )

  return (
    <FormSheet visible={visible} title={activity ? 'Edit activity' : 'Add activity'} onClose={onClose} onSave={save} busy={saving}>
      <Field label="Name" value={form.name} onChangeText={set('name')} />
      <DateField label="Date & time" withTime value={form.date} onChange={set('date')} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Select label="Sport" value={form.sport} options={SPORTS.map((s): [string, string] => [s, sportLabel(s)])} onChange={set('sport')} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Select label="Kind" value={form.kind} options={KINDS.map((k): [string, string] => [k, kindLabel(k)])} onChange={set('kind')} />
        <Select
          label="Intensity"
          value={form.intensity}
          options={[['', 'Not set'], ...INTENSITIES.map((i): [string, string] => [i, kindLabel(i)])]}
          onChange={set('intensity')}
        />
      </View>
      {activity?.kind === 'race' && form.kind !== 'race' && (
        <T muted style={{ fontSize: 12 }}>Only races have race results: any entered result will be removed.</T>
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {number('Duration (seconds)', 'duration')}
        {number('Distance (meters)', 'distance')}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {number('Avg HR (bpm)', 'avgHr')}
        {number('Calories', 'calories')}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {number('Elevation gain (m)', 'elevation')}
        {number('Avg speed (m/s)', 'avgSpeed')}
      </View>
      <Field label="Notes" value={form.notes} onChangeText={set('notes')} multiline />
      {(gear.length > 0 || (!!form.gear && form.gear !== DEFAULT_GEAR)) && (
        <GearSelect gear={gear} sport={form.sport} value={form.gear} withDefault={!activity} onChange={set('gear')} />
      )}
      {!isLeg && (
        <View style={{ gap: 6 }}>
          <T muted style={{ fontSize: 11, fontWeight: '600' }}>Friends</T>
          <FriendPicker
            friends={friends}
            selected={selected}
            onToggle={(f) => setSelected((list) => (list.includes(f.id) ? list.filter((id) => id !== f.id) : [...list, f.id]))}
            onCreated={(f) => {
              setFriends((all) => [...all, f])
              setSelected((list) => [...list, f.id])
            }}
          />
        </View>
      )}
    </FormSheet>
  )
}

/** Asks for confirmation, then deletes the activity. */
export function confirmDelete(activity: Activity, onDeleted: () => void, notify: ReturnType<typeof useNotify>) {
  Alert.alert(`Delete '${activity.name}'?`, 'This action cannot be undone.', [
    { text: 'Cancel', style: 'cancel' },
    {
      text: 'Delete',
      style: 'destructive',
      onPress: async () => {
        try {
          await api.delete(`/activities/${activity.id}`)
          onDeleted()
        } catch (error) {
          notify(`Failed to delete: ${(error as Error).message}`, 'error')
        }
      },
    },
  ])
}

interface UploadItem {
  key: string
  name: string
  /** skipped: the server already has an activity at that time. */
  status: 'pending' | 'done' | 'skipped' | 'error'
  /** Progress while a Strava export zip imports, or its result. */
  detail?: string
  error?: string
}

const isZip = (name: string) => /\.zip$/i.test(name)

/**
 * Pick activity files: .fit from a watch, .gpx/.tcx (optionally gzipped) from Strava or Apple
 * Health, or a whole Strava export .zip. Each is imported as soon as it is picked.
 */
export function UploadSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const c = useColors()
  const [items, setItems] = useState<UploadItem[]>([])

  useEffect(() => {
    if (visible) setItems([])
  }, [visible])

  const update = (key: string, change: Partial<UploadItem>) =>
    setItems((list) => list.map((i) => (i.key === key ? { ...i, ...change } : i)))

  const uploadFile = (key: string, file: PickedFile) => {
    const form = new FormData()
    // React Native's FormData takes a file as { uri, name, type }
    form.append('file', { uri: file.uri, name: file.name, type: 'application/octet-stream' } as unknown as Blob)
    api.upload('/activities/upload-fit', form).then(
      () => update(key, { status: 'done' }),
      (error: Error) =>
        error instanceof ApiError && error.status === 409
          ? update(key, { status: 'skipped', error: 'Already imported' })
          : update(key, { status: 'error', error: error.message }),
    )
  }

  // A Strava export: its activity files one by one, as on the Sync screen, with no date range
  const importZip = async (key: string, file: PickedFile) => {
    let close = () => {}
    try {
      const zip = await openStravaZip(file.uri)
      close = zip.close
      await importStravaGear(zip.gear)
      const summary = await importStravaActivities(zip.activities, {
        range: { sinceMs: null, untilMs: null },
        onProgress: (progress) => update(key, { detail: progress.message }),
      })
      const failed = summary.errors.length
      update(key, {
        status: failed ? 'error' : 'done',
        detail: `${summary.imported} imported, ${summary.skipped} already there`,
        error: failed ? `${failed} failed` : undefined,
      })
    } catch (error) {
      update(key, { status: 'error', detail: undefined, error: (error as Error).message })
    } finally {
      close()
    }
  }

  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true, type: '*/*' })
    if (result.canceled) return
    for (const asset of result.assets) {
      const key = `${asset.uri}-${Math.random()}`
      const file = { name: asset.name, uri: asset.uri }
      setItems((list) => [...list, { key, name: file.name, status: 'pending' }])
      if (isZip(file.name)) void importZip(key, file)
      else uploadFile(key, file)
    }
  }

  const pending = items.filter((i) => i.status === 'pending').length
  const ok = items.filter((i) => i.status === 'done').length
  const skipped = items.filter((i) => i.status === 'skipped').length
  const failed = items.filter((i) => i.status === 'error').length
  const status = pending
    ? `Processing… (${pending} remaining)`
    : [ok ? `${ok} imported` : '', skipped ? `${skipped} already there` : '', failed ? `${failed} failed` : '']
        .filter(Boolean)
        .join(', ')

  return (
    <FormSheet visible={visible} title="Upload activities" onClose={() => !pending && onClose()} onSave={() => !pending && onClose()} saveLabel="Done">
      <Caption>
        Garmin .fit files, .gpx or .tcx files from Strava or Apple Health, or a whole Strava export .zip. Keep this open until
        they are imported.
      </Caption>
      <Button title="Choose files" icon="upload_file" onPress={pick} />
      {status ? <T>{status}</T> : null}
      {items.map((item) => (
        <View key={item.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {item.status === 'pending' ? (
            <ActivityIndicator size="small" />
          ) : (
            <Icon
              name={item.status === 'done' ? 'check_circle' : item.status === 'skipped' ? 'do_not_disturb_on' : 'error'}
              size={18}
              color={item.status === 'done' ? c.positive : item.status === 'skipped' ? c.muted : c.negative}
            />
          )}
          <View style={{ flex: 1 }}>
            <T numberOfLines={1}>{item.name}</T>
            {item.detail ? <T muted numberOfLines={1} style={{ fontSize: 12 }}>{item.detail}</T> : null}
          </View>
          {item.error && (
            <T style={{ color: item.status === 'skipped' ? c.muted : c.negative, fontSize: 12, flexShrink: 1 }} numberOfLines={2}>
              {item.error}
            </T>
          )}
        </View>
      ))}
    </FormSheet>
  )
}
