import { useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import {
  Button,
  CircularProgress,
  Dialog,
  DialogContent,
  MenuItem,
  TextField,
} from '@mui/material'
import { api } from '../lib/api'
import { INTENSITIES, KINDS, SPORTS, kindLabel, sportLabel } from '@kinetic/shared/format/format'
import { activityForm, activityPayload } from '@kinetic/shared/format/forms'
import type { ActivityForm } from '@kinetic/shared/format/forms'
import type { Activity, Friend, Gear } from '@kinetic/shared/core/types'
import { FriendPicker } from './FriendPicker'
import { GearSelect } from './GearParts'
import { DateField } from './DateField'
import { Icon } from './icons'
import { useNotify } from './Notify'
import { useBackgroundJobs } from '../lib/backgroundJobs'

interface EditProps {
  open: boolean
  /** The activity to edit, or null to add one manually. */
  activity: Activity | null
  onClose: () => void
  onSaved: () => void
}

/** Add or edit an activity by hand. */
export function ActivityEditDialog({ open, activity, onClose, onSaved }: EditProps) {
  const notify = useNotify()
  const isEdit = activity !== null
  // A multisport leg takes its friends from the event: they are edited there
  const isLeg = !!activity?.parent_id
  const [form, setForm] = useState<Record<string, string>>({})
  const [friends, setFriends] = useState<Friend[]>([])
  const [selected, setSelected] = useState<Friend[]>([])
  const [gear, setGear] = useState<Gear[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    const a = activity
    setForm(activityForm(a))
    setSelected([])
    api.get<Friend[]>('/friends').then(setFriends).catch(() => setFriends([]))
    api.get<Gear[]>('/gear').then(setGear).catch(() => setGear([]))
    if (a) {
      api.get<Friend[]>(`/activities/${a.id}/friends`).then(setSelected).catch(() => setSelected([]))
    }
  }, [open, activity])

  const set = (key: string) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const save = async () => {
    const result = activityPayload(form as ActivityForm, friends.length && !isLeg ? selected.map((f) => f.id) : null)
    if ('error' in result) {
      notify(result.error, 'error')
      return
    }
    const { payload } = result
    setSaving(true)
    try {
      if (isEdit) await api.patch(`/activities/${activity.id}`, payload)
      else await api.post('/activities', payload)
      notify('Saved!', 'success')
      onClose()
      onSaved()
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const numberField = (label: string, key: string, step = 1) => (
    <TextField
      label={label}
      type="number"
      value={form[key] ?? ''}
      onChange={set(key)}
      className="flex-1"
      slotProps={{ htmlInput: { min: 0, step } }}
    />
  )

  return (
    <Dialog open={open} onClose={onClose} maxWidth={false}>
      <DialogContent className="column gap-4" sx={{ p: 2, width: 'min(600px, calc(100vw - 32px))', minWidth: { sm: 480 } }}>
        <div className="text-h6 q-mb-md">{isEdit ? 'Edit Activity' : 'Add Activity Manually'}</div>
        <TextField label="Name" value={form.name ?? ''} onChange={set('name')} className="w-full" />
        <DateField label="Date & time" withTime value={form.date ?? ''} onChange={(v) => setForm((f) => ({ ...f, date: v }))} className="w-full" />
        <div className="row no-wrap w-full gap-3">
          <TextField select label="Sport" value={form.sport ?? 'running'} onChange={set('sport')} className="flex-1">
            {SPORTS.map((s) => (
              <MenuItem key={s} value={s}>
                {sportLabel(s)}
              </MenuItem>
            ))}
          </TextField>
        </div>
        <div className="row no-wrap w-full gap-3">
          <TextField
            select
            label="Kind"
            value={form.kind ?? 'training'}
            onChange={set('kind')}
            className="flex-1"
            helperText={
              activity?.kind === 'race' && form.kind !== 'race' ? 'Only races have race results: any entered result will be removed.' : undefined
            }
          >
            {KINDS.map((k) => (
              <MenuItem key={k} value={k}>
                {kindLabel(k)}
              </MenuItem>
            ))}
          </TextField>
          <TextField select label="Intensity" value={form.intensity ?? ''}
            onChange={set('intensity')}
            className="flex-1"
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            <MenuItem value="">
              <em>Not set</em>
            </MenuItem>
            {INTENSITIES.map((i) => (
              <MenuItem key={i} value={i}>
                {kindLabel(i)}
              </MenuItem>
            ))}
          </TextField>
        </div>
        <div className="row no-wrap w-full gap-3">
          {numberField('Duration (seconds)', 'duration')}
          {numberField('Distance (meters)', 'distance')}
        </div>
        <div className="row no-wrap w-full gap-3">
          {numberField('Avg HR (bpm)', 'avgHr')}
          {numberField('Calories', 'calories')}
        </div>
        <div className="row no-wrap w-full gap-3">
          {numberField('Elevation gain (m)', 'elevation')}
          {numberField('Avg speed (m/s)', 'avgSpeed', 0.1)}
        </div>
        <TextField label="Notes" value={form.notes ?? ''} onChange={set('notes')} multiline minRows={2} className="w-full" />
        {(gear.length > 0 || (form.gear && form.gear !== 'default')) && (
          <GearSelect
            gear={gear}
            sport={form.sport ?? 'running'}
            value={form.gear ?? ''}
            withDefault={!isEdit}
            onChange={(v) => setForm((f) => ({ ...f, gear: v }))}
            className="w-full"
          />
        )}
        {!isLeg && (
          <FriendPicker
            className="w-full"
            friends={friends}
            value={selected}
            onChange={setSelected}
            onCreated={(friend) => setFriends((all) => [...all, friend])}
            placeholder={selected.length ? '' : 'Type a name to add someone new'}
          />
        )}
        <div className="row justify-end gap-2 q-mt-md w-full">
          <Button color="inherit" onClick={onClose}>Cancel</Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface DeleteProps {
  activity: Activity | null
  onClose: () => void
  onDeleted: () => void
}

export function ConfirmDeleteDialog({ activity, onClose, onDeleted }: DeleteProps) {
  const notify = useNotify()
  const remove = async () => {
    if (!activity) return
    try {
      await api.delete(`/activities/${activity.id}`)
      onClose()
      onDeleted()
    } catch (error) {
      notify(`Failed to delete: ${(error as Error).message}`, 'error')
    }
  }
  return (
    <Dialog open={!!activity} onClose={onClose}>
      <DialogContent className="column gap-2" sx={{ p: 2 }}>
        <div className="text-h6">Delete '{activity?.name}'?</div>
        <div className="text-grey-6">This action cannot be undone.</div>
        <div className="row justify-end gap-2 q-mt-md w-full">
          <Button color="inherit" onClick={onClose}>Cancel</Button>
          <Button variant="contained" color="error" onClick={remove}>
            Delete
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// Single activity files, gzipped or not, and the export zips of Strava and Apple Health
const UPLOAD_ACCEPT = '.fit,.gpx,.tcx,.gz,.zip,application/zip'

/**
 * Upload activity files: .fit from a watch, .gpx/.tcx (optionally gzipped) from Strava or Apple
 * Health, or a whole Strava or Apple Health export .zip. The uploads run in the background, so the
 * dialog can be closed (and the page left) while they are still going; the header shows their progress.
 */
export function UploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { uploads: items, uploadFiles, clearUploads, apple, strava } = useBackgroundJobs()
  const exports = [
    strava.running && { key: 'strava', name: strava.label, detail: strava.progress?.message ?? 'Importing Strava export…' },
    apple.running && { key: 'apple', name: apple.fileName, detail: apple.progress?.message ?? 'Importing Apple Health export…' },
  ].filter((e): e is { key: string; name: string; detail: string } => !!e)
  const [dragging, setDragging] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  // A fresh list each time, keeping uploads that are still going
  useEffect(() => {
    if (open) clearUploads()
  }, [open, clearUploads])

  const upload = (files: FileList | null) => {
    if (files?.length) uploadFiles(Array.from(files))
  }

  const pending = items.filter((i) => i.status === 'queued' || i.status === 'uploading').length
  const ok = items.filter((i) => i.status === 'done').length
  const skipped = items.filter((i) => i.status === 'skipped').length
  const failed = items.filter((i) => i.status === 'error').length
  const status = pending
    ? `Processing… (${pending} remaining)`
    : [ok ? `${ok} imported` : '', skipped ? `${skipped} already there` : '', failed ? `${failed} failed` : '']
        .filter(Boolean)
        .join(', ')

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDragging(false)
    upload(e.dataTransfer.files)
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth={false}>
      <DialogContent sx={{ p: 3, width: 'min(520px, calc(100vw - 32px))' }}>
        <div className="text-h6 q-mb-xs">Upload activities</div>
        <div className="text-body2 text-grey-6 q-mb-md">
          Garmin .fit files, .gpx or .tcx files from Strava or Apple Health, or a whole Strava or Apple Health
          export .zip. They upload in the background: you can close this and keep browsing.
        </div>
        <div className="row items-center gap-2 q-mb-sm" style={{ minHeight: 24 }}>
          {pending > 0 && <CircularProgress size={18} />}
          <span className="text-body2">{status}</span>
        </div>
        <div
          className="upload-box q-mb-md"
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          style={{
            border: `1px solid var(--border)`,
            borderRadius: 4,
            overflow: 'hidden',
            boxShadow: dragging ? '0 0 0 2px var(--primary)' : undefined,
          }}
        >
          <div
            className="row items-center no-wrap gap-2 clickable"
            style={{ background: 'var(--primary)', color: '#fff', padding: '8px 12px' }}
            onClick={() => input.current?.click()}
          >
            <div className="flex-1">
              <div className="text-subtitle2">Drop files here or click to browse</div>
              <div className="text-caption" style={{ opacity: 0.85 }}>
                {items.length ? `${items.length} file${items.length === 1 ? '' : 's'}` : '.fit, .gpx, .tcx or an export .zip'}
              </div>
            </div>
            <Icon name="add_box" />
          </div>
          <div style={{ maxHeight: 220, overflowY: 'auto', padding: items.length || exports.length ? 8 : 0 }}>
            {exports.map((job) => (
              <div key={job.key} className="row items-center no-wrap gap-2 text-body2" style={{ padding: '2px 4px' }}>
                <CircularProgress size={14} />
                <span className="ellipsis flex-1">{job.name}</span>
                <span className="text-caption text-grey-6 ellipsis">{job.detail}</span>
              </div>
            ))}
            {items.map((item) => (
              <div key={item.key} className="row items-center no-wrap gap-2 text-body2" style={{ padding: '2px 4px' }}>
                {item.status === 'uploading' ? (
                  <CircularProgress size={14} />
                ) : item.status === 'queued' ? (
                  <Icon name="schedule" size={16} className="text-grey-6" />
                ) : item.status === 'skipped' ? (
                  <Icon name="do_not_disturb_on" size={16} className="text-grey-6" />
                ) : (
                  <Icon
                    name={item.status === 'done' ? 'check_circle' : 'error'}
                    size={16}
                    className={item.status === 'done' ? 'text-positive' : 'text-negative'}
                  />
                )}
                <span className="ellipsis flex-1">{item.name}</span>
                {item.error && (
                  <span className={`text-caption ellipsis ${item.status === 'skipped' ? 'text-grey-6' : 'text-negative'}`}>
                    {item.error}
                  </span>
                )}
              </div>
            ))}
          </div>
          <input
            ref={input}
            type="file"
            accept={UPLOAD_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              upload(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
        <div className="row justify-end">
          <Button variant="contained" onClick={onClose}>
            {pending > 0 ? 'Continue in background' : 'Done'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
