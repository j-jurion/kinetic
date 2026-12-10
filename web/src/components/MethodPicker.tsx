// The prediction method picker, shown wherever a race time is predicted. The pick is shared by
// every prediction in the app (predictionChoice.ts), so switching here switches them all.
import { useSyncExternalStore } from 'react'
import { Checkbox, FormControlLabel, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { predictionChoice, setPredictionChoice, setTandaEffect, subscribePredictionChoice, tandaEffect } from '@kinetic/shared/goals/predictionChoice'
import { METHOD_DESCRIPTIONS, METHOD_LABELS, pickMethod } from '@kinetic/shared/goals/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '@kinetic/shared/goals/predictionMethods'
import { Icon } from './icons'

/** The method picked for every prediction, or null when none was picked yet. */
export const usePredictionChoice = () => useSyncExternalStore(subscribePredictionChoice, predictionChoice)

/** Whether Tanda's effect is on for every prediction. */
export const useTandaEffect = () => useSyncExternalStore(subscribePredictionChoice, tandaEffect)

/** The method to predict with given what can predict: the pick when it can, else the first that can. */
export function usePredictionMethod(methods: MethodAvailability[]): PredictionMethod {
  return pickMethod(methods, usePredictionChoice())
}

/** Which method predicts; methods without enough data are locked, with why. */
export function MethodPicker({ methods, value, label = 'Predicted with' }: { methods: MethodAvailability[]; value: PredictionMethod; label?: string }) {
  const current = methods.find((m) => m.method === value)
  const locked = methods.filter((m) => !m.available)
  const tanda = useTandaEffect()
  return (
    <div className="column gap-1 w-full scheme-methods">
      <div className="row items-center gap-2 flex-wrap">
        <span className="text-body2 text-weight-bold">{label}</span>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={value}
          aria-label="Prediction method"
          onChange={(_, next: PredictionMethod | null) => next && setPredictionChoice(next)}
        >
          {methods.map((m) => (
            <ToggleButton key={m.method} value={m.method} disabled={!m.available} sx={{ px: 1.5, py: 0.25, gap: 0.5 }}>
              {!m.available && <Icon name="lock" size={14} />}
              {METHOD_LABELS[m.method]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <FormControlLabel
          sx={{ m: 0 }}
          control={<Checkbox size="small" checked={tanda} onChange={(e) => setTandaEffect(e.target.checked)} sx={{ p: 0.5 }} />}
          label={<span className="text-body2">Tanda&apos;s effect</span>}
        />
      </div>
      <span className="text-caption text-grey-6">
        {METHOD_DESCRIPTIONS[value]} {current?.available ? current.detail : ''}
      </span>
      {tanda && <span className="text-caption text-grey-6">{value === 'volume' ? "Tanda's effect is built into the marathon volume method." : "Tanda's effect: more weekly running than in the 8 weeks before your effort makes the prediction faster, less makes it slower (the full effect for the marathon, a share for shorter races)."}</span>}
      {locked.map((m) => (
        <span key={m.method} className="row items-start no-wrap gap-1 text-caption text-grey-6">
          <Icon name="info" size={14} className="shrink-0" />
          <span>
            <b>{METHOD_LABELS[m.method]} unavailable:</b> {m.available ? '' : m.reason}
          </span>
        </span>
      ))}
    </div>
  )
}
