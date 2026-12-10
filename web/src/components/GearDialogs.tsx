import { useEffect, useState } from 'react'
import { Button, Checkbox, Dialog, DialogContent, FormControlLabel, InputAdornment, MenuItem, TextField } from '@mui/material'
import { SPORTS, sportLabel } from '@kinetic/shared/format/format'
import { GEAR_KINDS, gearForm, gearPayload, type GearFormValues } from '@kinetic/shared/activities/gear'
import type { Gear, GearKind } from '@kinetic/shared/core/types'
import { api } from '../lib/api'
import { useNotify } from './Notify'

const errorMessage = (error: unknown) => (error as Error).message

/** Add gear, or edit it: name, kind, brand and model, default sports, distances, retired. */
export function EditGearDialog({
  gear,
  onClose,
  onSaved,
}: {
  /** The gear to edit, `{}` to add gear, or null when closed. */
  gear: Partial<Gear> | null
  onClose: () => void
  onSaved: (gear: Gear) => void
}) {
  const notify = useNotify()
  const [form, setForm] = useState<GearFormValues>(gearForm(null))
  const [saving, setSaving] = useState(false)
  const isNew = !gear?.id

  useEffect(() => {
    if (gear) setForm(gearForm(gear))
  }, [gear])

  const set = <K extends keyof GearFormValues>(key: K, value: GearFormValues[K]) => setForm((f) => ({ ...f, [key]: value }))
  const setKind = (kind: GearKind) =>
    setForm((f) => (isNew ? { ...gearForm({ kind }), name: f.name, brand: f.brand, model: f.model, notes: f.notes } : { ...f, kind }))

  const save = async () => {
    const result = gearPayload(form)
    if ('error' in result) {
      notify(result.error, 'warning')
      return
    }
    setSaving(true)
    try {
      const saved = isNew ? await api.post<Gear>('/gear', result.payload) : await api.patch<Gear>(`/gear/${gear?.id}`, result.payload)
      notify(isNew ? 'Gear added!' : 'Saved', 'success')
      onClose()
      onSaved(saved)
    } catch (error) {
      notify(`Failed to save: ${errorMessage(error)}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const kmAdornment = { input: { endAdornment: <InputAdornment position="end">km</InputAdornment> } }
  return (
    <Dialog open={gear !== null} onClose={onClose} maxWidth={false}>
      <DialogContent sx={{ p: 2, width: 'min(520px, calc(100vw - 32px))' }} className="column gap-3">
        <div className="text-h6">{isNew ? 'Add gear' : `Edit ${gear?.name}`}</div>
        <div className="row no-wrap w-full gap-3">
          <TextField label="Name" value={form.name} autoFocus className="flex-1" onChange={(e) => set('name', e.target.value)} />
          <TextField select label="Kind" value={form.kind} sx={{ width: 130 }} onChange={(e) => setKind(e.target.value as GearKind)}>
            {GEAR_KINDS.map(([kind, label]) => (
              <MenuItem key={kind} value={kind}>
                {label}
              </MenuItem>
            ))}
          </TextField>
        </div>
        <div className="row no-wrap w-full gap-3">
          <TextField label="Brand" value={form.brand} className="flex-1" onChange={(e) => set('brand', e.target.value)} />
          <TextField label="Model" value={form.model} className="flex-1" onChange={(e) => set('model', e.target.value)} />
        </div>
        <TextField
          select
          label="Default for"
          value={form.sports}
          fullWidth
          helperText="New activities of these sports get this gear"
          slotProps={{
            select: {
              multiple: true,
              displayEmpty: true,
              renderValue: (value) => ((value as string[]).length ? (value as string[]).map(sportLabel).join(', ') : 'No sport'),
            },
            inputLabel: { shrink: true },
          }}
          onChange={(e) => set('sports', e.target.value as unknown as string[])}
        >
          {SPORTS.map((s) => (
            <MenuItem key={s} value={s} dense>
              <Checkbox size="small" checked={form.sports.includes(s)} sx={{ p: 0, mr: 1 }} />
              {sportLabel(s)}
            </MenuItem>
          ))}
        </TextField>
        <div className="row no-wrap w-full gap-3">
          <TextField
            label="Distance before Kinetic"
            type="number"
            value={form.startKm}
            className="flex-1"
            onChange={(e) => set('startKm', e.target.value)}
            slotProps={{ ...kmAdornment, htmlInput: { min: 0, step: 0.1 } }}
          />
          <TextField
            label="Replace after"
            type="number"
            value={form.maxKm}
            className="flex-1"
            onChange={(e) => set('maxKm', e.target.value)}
            slotProps={{ ...kmAdornment, htmlInput: { min: 0, step: 1 } }}
          />
        </div>
        <TextField label="Notes" value={form.notes} multiline minRows={2} fullWidth onChange={(e) => set('notes', e.target.value)} />
        {!isNew && (
          <FormControlLabel
            control={<Checkbox checked={form.retired} onChange={(e) => set('retired', e.target.checked)} />}
            label="Retired (no longer used, not offered for new activities)"
          />
        )}
        <div className="row justify-end gap-2 w-full">
          <Button color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            {isNew ? 'Add' : 'Save'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Confirm, then delete gear; its activities stay, without gear. */
export function RemoveGearDialog({ gear, onClose, onRemoved }: { gear: Gear | null; onClose: () => void; onRemoved: () => void }) {
  const notify = useNotify()
  const count = gear?.activity_count ?? 0
  const remove = async () => {
    if (!gear) return
    try {
      await api.delete(`/gear/${gear.id}`)
      onClose()
      onRemoved()
    } catch (error) {
      notify(`Failed to remove: ${errorMessage(error)}`, 'error')
    }
  }
  return (
    <Dialog open={gear !== null} onClose={onClose}>
      <DialogContent sx={{ p: 2, width: 'min(400px, calc(100vw - 32px))' }}>
        <div className="text-h6 q-mb-sm">Remove {gear?.name}?</div>
        <div className="text-body2 text-grey-7">
          {count
            ? `The ${count} ${count === 1 ? 'activity' : 'activities'} done with it are kept, without gear.`
            : 'No activities use it.'}{' '}
          To keep its history, mark it as retired instead.
        </div>
        <div className="row justify-end gap-2 q-mt-md">
          <Button color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" color="error" onClick={remove}>
            Remove
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
