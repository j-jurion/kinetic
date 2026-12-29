// The distance of each leg of a multisport race: the mobile version of web/src/components/goals/LegFields.tsx.
import { View } from 'react-native'
import { sportColor, sportLabel } from '@kinetic/shared/format/format'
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
import { Button, Caption, Field, FilterChip, IconButton, Select, useColors } from '../ui'

/** The distance of each leg, with common races to pick from and their total. */
export function LegFields({ form, onChange }: { form: GoalForm; onChange: (change: (form: GoalForm) => GoalForm) => void }) {
  const c = useColors()
  const names = legNames(form.legs)
  const free = legsAreFree(form.sport)
  const distance = (i: number) => (
    <Field
      key={i}
      label={`${free ? 'Distance' : names[i]} (${distanceUnit(form.legs[i].sport)})`}
      accessibilityLabel={`${names[i]} distance in ${distanceUnit(form.legs[i].sport)}`}
      keyboardType="decimal-pad"
      value={form.legs[i].distance}
      onChangeText={(v) => onChange((f) => changeLeg(f, i, { distance: v }))}
      style={{ flex: 1 }}
    />
  )
  return (
    <View style={{ gap: 8 }}>
      {free ? (
        form.legs.map((leg, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <Select
              label={`Leg ${i + 1}`}
              value={leg.sport}
              options={LEG_SPORT_CHOICES.map((s): [string, string] => [s, sportLabel(s)])}
              onChange={(sport) => onChange((f) => changeLeg(f, i, { sport }))}
              style={{ flex: 1 }}
            />
            {distance(i)}
            {form.legs.length > MIN_LEGS && (
              <IconButton icon="close" size={20} onPress={() => onChange((f) => removeLeg(f, i))} label={`Remove leg ${i + 1}`} />
            )}
          </View>
        ))
      ) : (
        <View style={{ flexDirection: 'row', gap: 8 }}>{form.legs.map((_, i) => distance(i))}</View>
      )}
      {!!LEG_PRESETS[form.sport] && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {LEG_PRESETS[form.sport].map(([label, legs]) => (
            <FilterChip
              key={label}
              label={label}
              on={legsPicked(form, legs)}
              color={sportColor(form.sport, c.primary)}
              onPress={() => onChange((f) => pickLegs(f, legs))}
            />
          ))}
        </View>
      )}
      {free && form.legs.length < MAX_LEGS && <Button title="Add a leg" icon="add" variant="outlined" onPress={() => onChange(addLeg)} />}
      <Caption>{legsTotalText(form)}</Caption>
    </View>
  )
}
