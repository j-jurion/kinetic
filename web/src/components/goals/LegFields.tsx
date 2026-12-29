import { Button, Chip, IconButton, InputAdornment, MenuItem, TextField } from '@mui/material'
import { sportLabel } from '@kinetic/shared/format/format'
import {
  LEG_PRESETS,
  LEG_SPORT_CHOICES,
  MAX_LEGS,
  MIN_LEGS,
  addLeg,
  changeLeg,
  distanceUnit,
  legNames,
  legsAreFree,
  legsPicked,
  legsTotalText,
  pickLegs,
  removeLeg,
} from '@kinetic/shared/goals/goals'
import type { GoalForm } from '@kinetic/shared/goals/goals'
import { Icon } from '../icons'

/** The distance of each leg of a multisport race, with common races to pick from and their total. */
export function LegFields({ form, onChange }: { form: GoalForm; onChange: (change: (form: GoalForm) => GoalForm) => void }) {
  const names = legNames(form.legs)
  const free = legsAreFree(form.sport)
  const distance = (i: number) => (
    <TextField
      key={i}
      label={free ? 'Distance' : names[i]}
      value={form.legs[i].distance}
      onChange={(e) => onChange((f) => changeLeg(f, i, { distance: e.target.value }))}
      className="flex-1"
      slotProps={{
        input: { endAdornment: <InputAdornment position="end">{distanceUnit(form.legs[i].sport)}</InputAdornment> },
        htmlInput: { inputMode: 'decimal', 'aria-label': `${names[i]} distance` },
      }}
    />
  )
  return (
    <div className="column gap-2 w-full">
      {free ? (
        form.legs.map((leg, i) => (
          <div key={i} className="row no-wrap items-center w-full gap-2">
            <TextField
              select
              label={`Leg ${i + 1}`}
              value={leg.sport}
              onChange={(e) => onChange((f) => changeLeg(f, i, { sport: e.target.value }))}
              className="flex-1"
            >
              {LEG_SPORT_CHOICES.map((s) => (
                <MenuItem key={s} value={s}>
                  {sportLabel(s)}
                </MenuItem>
              ))}
            </TextField>
            {distance(i)}
            <IconButton size="small" disabled={form.legs.length <= MIN_LEGS} onClick={() => onChange((f) => removeLeg(f, i))} aria-label={`Remove leg ${i + 1}`}>
              <Icon name="close" size={18} />
            </IconButton>
          </div>
        ))
      ) : (
        <div className="row no-wrap w-full gap-2">{form.legs.map((_, i) => distance(i))}</div>
      )}
      <div className="row items-center w-full gap-2">
        {LEG_PRESETS[form.sport]?.map(([label, legs]) => {
          const on = legsPicked(form, legs)
          return (
            <Chip
              key={label}
              label={label}
              size="small"
              variant={on ? 'filled' : 'outlined'}
              color={on ? 'primary' : 'default'}
              onClick={() => onChange((f) => pickLegs(f, legs))}
            />
          )
        })}
        {free && form.legs.length < MAX_LEGS && (
          <Button size="small" startIcon={<Icon name="add" size={18} />} onClick={() => onChange(addLeg)}>
            Add a leg
          </Button>
        )}
      </div>
      <div className="text-caption text-grey-6">{legsTotalText(form)}</div>
    </div>
  )
}
