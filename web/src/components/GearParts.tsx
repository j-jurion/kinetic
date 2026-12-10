import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MenuItem, TextField } from '@mui/material'
import { DEFAULT_GEAR } from '@kinetic/shared/format/forms'
import { brandModel, defaultForLabel, gearChoices, gearIcon, gearKm, gearUseLabel, wear, wearLabel } from '@kinetic/shared/activities/gear'
import type { Activity, Gear } from '@kinetic/shared/core/types'
import { api } from '../lib/api'
import { Icon } from './icons'
import { useNotify } from './Notify'

/** How far the gear is through its replacement distance; nothing without one. */
export function WearBar({ gear }: { gear: Gear }) {
  const w = wear(gear)
  if (!w) return null
  const label = wearLabel(gear)
  return (
    <div className={`gear-wear gear-wear--${w.level}`}>
      <div
        className="gear-wear-track"
        role="meter"
        aria-label="Wear"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(Math.min(w.fraction, 1) * 100)}
        aria-valuetext={label ?? undefined}
      >
        <div className="gear-wear-fill" style={{ width: `${Math.min(w.fraction, 1) * 100}%` }} />
      </div>
      <span className="gear-wear-label text-caption text-grey-6">{label}</span>
    </div>
  )
}

export function GearIcon({ gear, size = 24 }: { gear: Pick<Gear, 'kind'>; size?: number }) {
  return (
    <span className="gear-icon" style={{ width: size + 20, height: size + 20 }}>
      <Icon name={gearIcon(gear.kind)} size={size} />
    </span>
  )
}

/** Name, brand and model, total distance, use and wear of one piece of gear. */
export function GearSummary({ gear }: { gear: Gear }) {
  const subtitle = brandModel(gear)
  const defaults = defaultForLabel(gear)
  return (
    <>
      <div className="row items-center no-wrap gap-3 w-full min-w-0">
        <GearIcon gear={gear} />
        <div className="column gap-0 flex-1 min-w-0">
          <span className="text-weight-bold text-body1 ellipsis w-full">{gear.name}</span>
          {subtitle && <span className="text-caption text-grey-6 ellipsis w-full">{subtitle}</span>}
        </div>
        <span className="gear-distance">{gearKm(gear.distance_meters)}</span>
      </div>
      <WearBar gear={gear} />
      <div className="row items-center gap-2 gear-meta">
        <span className="text-caption text-grey-6">{gearUseLabel(gear)}</span>
        {gear.retired && <span className="gear-chip">Retired</span>}
        {defaults && (
          <span className="gear-chip" title={defaults}>
            <Icon name="star" size={12} /> {defaults}
          </span>
        )}
      </div>
    </>
  )
}

/** A dropdown of gear for an activity of `sport`: a gear id, '' for none, or DEFAULT_GEAR. */
export function GearSelect({
  gear,
  sport,
  value,
  onChange,
  withDefault = false,
  size,
  label = 'Gear',
  className,
}: {
  gear: Gear[]
  sport: string
  value: string
  onChange: (value: string) => void
  /** Offer "the default of the sport" (new activities). */
  withDefault?: boolean
  size?: 'small' | 'medium'
  label?: string
  className?: string
}) {
  const choices = gearChoices(gear, sport, value ? Number(value) : null)
  return (
    <TextField select label={label} value={value} size={size} className={className} onChange={(e) => onChange(e.target.value)}
      slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      {withDefault && <MenuItem value={DEFAULT_GEAR}>Default for the sport</MenuItem>}
      <MenuItem value="">No gear</MenuItem>
      {choices.map((g) => (
        <MenuItem key={g.id} value={String(g.id)}>
          <span className="row items-center no-wrap gap-2">
            <Icon name={gearIcon(g.kind)} size={18} className="text-grey-6" />
            {g.name}
            <span className="text-caption text-grey-6">
              {gearKm(g.distance_meters)}
              {g.retired ? ' · retired' : ''}
            </span>
          </span>
        </MenuItem>
      ))}
    </TextField>
  )
}

/** The gear of an activity on its page, with a dropdown to change it. */
export function ActivityGearCard({ activity, onChange }: { activity: Activity; onChange: () => void }) {
  const notify = useNotify()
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
    <div className="card w-full q-pa-md q-mb-md gap-2">
      <div className="card-label">Gear</div>
      <div className="row items-center gap-3 w-full">
        {current && (
          <Link to={`/gear/${current.id}`} className="row items-center no-wrap gap-2 card-link min-w-0" style={{ flex: '1 1 220px' }}>
            <GearIcon gear={current} size={20} />
            <div className="column gap-0 min-w-0">
              <span className="text-weight-bold text-body2 ellipsis">{current.name}</span>
              <span className="text-caption text-grey-6 ellipsis">
                {gearKm(current.distance_meters)} in total{wearLabel(current) ? ` · ${wearLabel(current)}` : ''}
              </span>
            </div>
          </Link>
        )}
        <GearSelect
          gear={gear}
          sport={activity.sport}
          value={activity.gear_id ? String(activity.gear_id) : ''}
          onChange={change}
          size="small"
          label={current ? 'Change gear' : 'Gear'}
          className={current ? undefined : 'w-full'}
        />
      </div>
    </div>
  )
}
