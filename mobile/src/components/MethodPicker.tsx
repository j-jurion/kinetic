// The prediction method picker, shown wherever a race time is predicted. The pick is shared by
// every prediction in the app (predictionChoice.ts), so switching here switches them all.
import { useSyncExternalStore } from 'react'
import { Switch, View } from 'react-native'
import { predictionChoice, setPredictionChoice, setTandaEffect, subscribePredictionChoice, tandaEffect } from '@kinetic/shared/goals/predictionChoice'
import { METHOD_DESCRIPTIONS, METHOD_LABELS, pickMethod } from '@kinetic/shared/goals/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '@kinetic/shared/goals/predictionMethods'
import { Caption, T, Toggle } from './ui'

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
  const tanda = useTandaEffect()
  return (
    <View style={{ gap: 4 }}>
      <T style={{ fontSize: 13, fontWeight: '700' }}>{label}</T>
      <Toggle<PredictionMethod>
        value={value}
        onChange={setPredictionChoice}
        options={methods.map((m): [PredictionMethod, string] => [m.method, METHOD_LABELS[m.method]])}
        disabled={methods.filter((m) => !m.available).map((m) => m.method)}
      />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Switch value={tanda} onValueChange={setTandaEffect} accessibilityLabel="Tanda's effect" />
        <T style={{ fontSize: 13 }}>Tanda&apos;s effect</T>
      </View>
      <Caption>
        {METHOD_DESCRIPTIONS[value]} {current?.available ? current.detail : ''}
      </Caption>
      {tanda && <Caption>{value === 'volume' ? "Tanda's effect is built into the marathon volume method." : "Tanda's effect: more weekly running than in the 8 weeks before your effort makes the prediction faster, less makes it slower (the full effect for the marathon, a share for shorter races)."}</Caption>}
      {methods.map((m) =>
        m.available ? null : (
          <Caption key={m.method}>
            {METHOD_LABELS[m.method]} unavailable: {m.reason}
          </Caption>
        ),
      )}
    </View>
  )
}
