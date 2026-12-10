import { useRef } from 'react'
import { IconButton, InputAdornment, TextField } from '@mui/material'
import { formatDate, formatDateTime, parseDateInput } from '@kinetic/shared/format/format'
import { Icon } from './icons'

/**
 * A dd-mm-yyyy (or dd-mm-yyyy HH:MM with `withTime`) text field that opens the browser's calendar
 * when clicked; the date can still be typed after tabbing into the field.
 */
export function DateField({ label, value, onChange, withTime = false, helperText, className }: {
  label: string
  value: string
  onChange: (v: string) => void
  withTime?: boolean
  helperText?: string
  /** Replaces the default flexible width. */
  className?: string
}) {
  const picker = useRef<HTMLInputElement>(null)
  const iso = parseDateInput(value) ?? ''
  const open = () => {
    try {
      picker.current?.showPicker?.()
    } catch {
      // Not allowed here (no user gesture or inside a cross-origin frame): typing still works
    }
  }
  return (
    <TextField
      label={label}
      value={value}
      variant="outlined"
      size="small"
      placeholder={withTime ? 'dd-mm-yyyy HH:MM' : 'dd-mm-yyyy'}
      helperText={helperText}
      onChange={(e) => onChange(e.target.value)}
      className={className}
      sx={className ? undefined : { flex: '1 1 220px', minWidth: 0 }}
      slotProps={{
        inputLabel: { shrink: true },
        // On the input itself: a click on the label is passed on to it, so the picker opens once
        htmlInput: { onClick: open },
        input: {
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                size="small"
                onClick={(e) => {
                  e.stopPropagation()
                  open()
                }}
                aria-label={`Pick ${withTime ? 'a date and time' : 'a date'} for ${label}`}
              >
                <Icon name="edit_calendar" size={20} />
              </IconButton>
              <input
                ref={picker}
                type={withTime ? 'datetime-local' : 'date'}
                value={withTime ? iso.slice(0, 16) : iso.slice(0, 10)}
                tabIndex={-1}
                aria-hidden
                onChange={(e) => e.target.value && onChange(withTime ? formatDateTime(e.target.value) : formatDate(e.target.value))}
                style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none', right: 0, bottom: 0 }}
              />
            </InputAdornment>
          ),
        },
      }}
    />
  )
}
