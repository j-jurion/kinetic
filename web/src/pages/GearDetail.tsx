import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, IconButton } from '@mui/material'
import { hours } from '@kinetic/shared/activities/activityList'
import { formatDate } from '@kinetic/shared/format/format'
import { brandModel, defaultForLabel, gearKindLabel, gearKm } from '@kinetic/shared/activities/gear'
import type { ActivityRow, Gear } from '@kinetic/shared/core/types'
import { api, qs } from '../lib/api'
import { ActivityMonths } from '../components/ActivityMonths'
import { EmptyCard, Stat } from '../components/fields'
import { EditGearDialog, RemoveGearDialog } from '../components/GearDialogs'
import { GearIcon, WearBar } from '../components/GearParts'
import { Icon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import '../styles/gear.css'

/** One piece of gear: its distance, wear and the activities done with it. */
export function GearDetailPage() {
  const gearId = Number(useParams().id)
  const navigate = useNavigate()
  const notify = useNotify()
  const [gear, setGear] = useState<Gear | null>(null)
  const [missing, setMissing] = useState(false)
  const [activities, setActivities] = useState<ActivityRow[] | null>(null)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)

  const load = useCallback(() => {
    api.get<Gear>(`/gear/${gearId}`).then(setGear, () => setMissing(true))
    api.get<ActivityRow[]>(`/activities${qs({ gear: gearId })}`).then(setActivities, () => setActivities([]))
  }, [gearId])
  useEffect(load, [load])

  if (missing) return <EmptyCard icon="backpack">This gear no longer exists.</EmptyCard>
  if (!gear) return <PageLoading />

  const retire = async () => {
    try {
      setGear(await api.patch<Gear>(`/gear/${gear.id}`, { retired: !gear.retired }))
      notify(gear.retired ? `${gear.name} back in use` : `${gear.name} retired`, 'success')
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    }
  }
  const subtitle = [gearKindLabel(gear.kind), brandModel(gear), gear.retired ? 'Retired' : defaultForLabel(gear)]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <header className="page-header">
        <div className="page-header-main">
          <IconButton size="small" onClick={() => navigate('/gear')} aria-label="Back to gear">
            <Icon name="arrow_back" />
          </IconButton>
          <GearIcon gear={gear} size={30} />
          <div className="column gap-0 min-w-0">
            <div className="page-header-kicker">Gear</div>
            <h1 className="page-header-title ellipsis">{gear.name}</h1>
            <div className="page-header-subtitle">{subtitle}</div>
          </div>
        </div>
        <div className="page-header-actions">
          <Button variant="outlined" startIcon={<Icon name={gear.retired ? 'unarchive' : 'inventory_2'} size={18} />} onClick={retire}>
            {gear.retired ? 'Back in use' : 'Retire'}
          </Button>
          <IconButton onClick={() => setEditing(true)} aria-label="Edit gear">
            <Icon name="edit" size={20} />
          </IconButton>
          <IconButton color="error" onClick={() => setRemoving(true)} aria-label="Remove gear">
            <Icon name="delete" size={20} />
          </IconButton>
        </div>
      </header>

      <div className="stat-grid">
        <Stat label="Distance" value={gearKm(gear.distance_meters)} />
        <Stat label="Activities" value={gear.activity_count.toLocaleString('en')} />
        <Stat label="Time" value={hours(gear.duration_seconds)} />
        <Stat label="Climbing" value={`${Math.round(gear.elevation_gain_meters).toLocaleString('en')} m`} />
        <Stat label="First used" value={formatDate(gear.first_used) || '—'} />
        <Stat label="Last used" value={formatDate(gear.last_used) || '—'} />
      </div>
      {gear.max_distance_meters ? (
        <div className="card w-full gap-2">
          <div className="card-label">Wear · replace after {gearKm(gear.max_distance_meters)}</div>
          <WearBar gear={gear} />
        </div>
      ) : null}
      {gear.start_distance_meters > 0 && (
        <div className="text-caption text-grey-6">
          Includes {gearKm(gear.start_distance_meters)} done before Kinetic tracked it.
        </div>
      )}
      {gear.notes && <div className="card w-full text-body2" style={{ whiteSpace: 'pre-wrap' }}>{gear.notes}</div>}

      <SectionHeading icon="history">Activities</SectionHeading>
      {activities?.length === 0 && (
        <EmptyCard icon="backpack">No activities with {gear.name} yet. Pick it when you edit an activity.</EmptyCard>
      )}
      <ActivityMonths activities={activities} />

      <EditGearDialog gear={editing ? gear : null} onClose={() => setEditing(false)} onSaved={setGear} />
      <RemoveGearDialog gear={removing ? gear : null} onClose={() => setRemoving(false)} onRemoved={() => navigate('/gear')} />
    </>
  )
}
