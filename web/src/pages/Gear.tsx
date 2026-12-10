import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, IconButton, ListItemIcon, Menu, MenuItem } from '@mui/material'
import type { Gear } from '@kinetic/shared/core/types'
import { api } from '../lib/api'
import { EmptyCard, LoadFailed } from '../components/fields'
import { EditGearDialog, RemoveGearDialog } from '../components/GearDialogs'
import { GearSummary } from '../components/GearParts'
import { Icon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import '../styles/gear.css'

/** Shoes, bikes and other gear, with how far each has gone. */
export function GearPage() {
  const notify = useNotify()
  const [gear, setGear] = useState<Gear[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [editing, setEditing] = useState<Partial<Gear> | null>(null)
  const [removing, setRemoving] = useState<Gear | null>(null)

  const refresh = useCallback(() => {
    setFailed(false)
    api.get<Gear[]>('/gear').then(setGear, () => setFailed(true))
  }, [])
  useEffect(refresh, [refresh])

  const setRetired = async (g: Gear, retired: boolean) => {
    try {
      await api.patch(`/gear/${g.id}`, { retired })
      notify(retired ? `${g.name} retired` : `${g.name} back in use`, 'success')
      refresh()
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    }
  }

  const active = gear?.filter((g) => !g.retired) ?? []
  const retired = gear?.filter((g) => g.retired) ?? []
  const card = (g: Gear) => (
    <GearCard key={g.id} gear={g} onEdit={() => setEditing(g)} onRetire={() => setRetired(g, !g.retired)} onRemove={() => setRemoving(g)} />
  )

  return (
    <>
      <PageHeader
        icon="backpack"
        kicker="Equipment"
        title="Gear"
        subtitle="Your shoes, bikes and other gear, and how far they have gone. Strava imports and Garmin syncs bring in the gear of your activities."
      >
        <Button variant="contained" startIcon={<Icon name="add" size={20} />} onClick={() => setEditing({})}>
          Add gear
        </Button>
      </PageHeader>

      {failed && <LoadFailed message="Could not load your gear." onRetry={refresh} />}
      {gear === null && !failed && <PageLoading />}
      {gear?.length === 0 && (
        <EmptyCard icon="backpack">
          No gear yet. Add your shoes or bike, or import a Strava export or sync Garmin to bring in the gear of your
          activities.
        </EmptyCard>
      )}
      {active.length > 0 && <div className="gear-grid">{active.map(card)}</div>}
      {retired.length > 0 && (
        <>
          <SectionHeading icon="inventory_2">Retired</SectionHeading>
          <div className="gear-grid">{retired.map(card)}</div>
        </>
      )}

      <EditGearDialog gear={editing} onClose={() => setEditing(null)} onSaved={refresh} />
      <RemoveGearDialog gear={removing} onClose={() => setRemoving(null)} onRemoved={refresh} />
    </>
  )
}

function GearCard({ gear, onEdit, onRetire, onRemove }: { gear: Gear; onEdit: () => void; onRetire: () => void; onRemove: () => void }) {
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  return (
    <div className={`card gear-card ${gear.retired ? 'gear-card--retired' : ''}`}>
      <Link to={`/gear/${gear.id}`} className="column gap-2 w-full card-link" style={{ textDecoration: 'none' }}>
        <GearSummary gear={gear} />
      </Link>
      <IconButton
        size="small"
        aria-label={`Options for ${gear.name}`}
        onClick={(e) => setMenu(e.currentTarget)}
        style={{ position: 'absolute', right: 4, bottom: 4 }}
      >
        <Icon name="more_vert" size={20} />
      </IconButton>
      <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)} onClick={() => setMenu(null)}>
        <MenuItem onClick={onEdit}>
          <ListItemIcon>
            <Icon name="edit" size={18} />
          </ListItemIcon>
          Edit
        </MenuItem>
        <MenuItem onClick={onRetire}>
          <ListItemIcon>
            <Icon name={gear.retired ? 'unarchive' : 'inventory_2'} size={18} />
          </ListItemIcon>
          {gear.retired ? 'Back in use' : 'Retire'}
        </MenuItem>
        <MenuItem onClick={onRemove} sx={{ color: 'error.main' }}>
          <ListItemIcon>
            <Icon name="delete" size={18} color="currentColor" />
          </ListItemIcon>
          Remove
        </MenuItem>
      </Menu>
    </div>
  )
}
