// The pace calculator: time, distance or pace from the other two. The same as the web page
// (web/src/pages/PaceCalculator.tsx).
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { sportLabel } from '@kinetic/shared/format/format'
import type { SplitStrategy } from '@kinetic/shared/goals/campaignTools'
import {
  CALC_DISTANCES,
  CALC_SPORTS,
  calcDistanceLabel,
  calcDistanceText,
  calcExample,
  calcFieldError,
  calcFieldLabel,
  calcFieldOptions,
  calcFieldUnit,
  calcInputs,
  calcPlaceholder,
  calcSamePace,
  calcSolveFor,
  calcSplits,
  calcStats,
  calculate,
  usesSpeed,
} from '@kinetic/shared/training/paceCalculator'
import type { CalcField, CalcSport } from '@kinetic/shared/training/paceCalculator'
import { Caption, Card, CardTitle, Empty, Field, PageHeader, Screen, SectionHeading, Stat, StatGrid, T, Toggle, useColors } from '../components/ui'

export default function PaceCalculatorScreen() {
  const c = useColors()
  const [form, setForm] = useState(() => calcExample())
  const [strategy, setStrategy] = useState<SplitStrategy>('even')
  const result = useMemo(() => calculate(form), [form])
  const splits = useMemo(() => (result ? calcSplits(result, strategy) : []), [result, strategy])
  const paceLabel = calcFieldLabel('pace', form.sport)
  const cell = { flex: 1, fontVariant: ['tabular-nums' as const] }

  return (
    <Screen>
      <PageHeader kicker="Plan" title="Pace calculator" subtitle="Fill in two of time, distance and pace to get the third." />

      <Card>
        <Toggle<CalcSport>
          value={form.sport}
          onChange={(sport) => setForm(calcExample(sport, form.solve))}
          options={CALC_SPORTS.map((s) => [s, sportLabel(s)])}
        />
        <CardTitle
          right={
            <Toggle<CalcField>
              value={form.solve}
              onChange={(solve) => setForm(calcSolveFor(form, solve))}
              options={calcFieldOptions(form.sport)}
            />
          }
        >
          Calculate
        </CardTitle>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {calcInputs(form.solve).map((field) => {
            const unit = calcFieldUnit(field, form.sport)
            const label = calcFieldLabel(field, form.sport)
            return (
              <Field
                key={field}
                label={unit ? `${label} (${unit})` : label}
                placeholder={calcPlaceholder(field, form.sport)}
                value={form[field]}
                onChangeText={(text) => setForm({ ...form, [field]: text })}
                error={calcFieldError(form, field) ?? undefined}
                // A decimal keyboard has no colon, so only for numbers
                keyboardType={field === 'distance' || (field === 'pace' && usesSpeed(form.sport)) ? 'decimal-pad' : 'numbers-and-punctuation'}
                autoCorrect={false}
                style={{ flex: 1 }}
              />
            )
          })}
        </View>
        {form.solve !== 'distance' && (
          <Toggle<string>
            value={form.distance}
            onChange={(distance) => setForm({ ...form, distance })}
            options={CALC_DISTANCES[form.sport].map((d) => [calcDistanceText(d, form.sport), calcDistanceLabel(d, form.sport)])}
          />
        )}
        {result && (
          <StatGrid>
            {calcStats(result, form.solve).map(([label, value], i) => (
              <Stat key={label} label={label} value={value} color={i === 0 ? c.primary : undefined} />
            ))}
          </StatGrid>
        )}
      </Card>

      {!result && <Empty icon="calculate">Fill in both fields to see the result.</Empty>}
      {result && (
        <>
          <SectionHeading icon="straighten" title={usesSpeed(form.sport) ? 'Same speed, other distances' : 'Same pace, other distances'} />
          <Card>
            <StatGrid>
              {calcSamePace(result).map((row) => (
                <Stat key={row.meters} label={row.label} value={row.time} />
              ))}
            </StatGrid>
          </Card>
        </>
      )}
      {splits.length > 0 && (
        <>
          <SectionHeading icon="timer" title="Splits" />
          <Toggle<SplitStrategy>
            value={strategy}
            onChange={setStrategy}
            options={[
              ['even', 'Even'],
              ['negative', 'Negative split'],
            ]}
          />
          {strategy === 'negative' && <Caption>Start about 2% slower than the average pace and finish about 2% faster.</Caption>}
          <Card style={{ gap: 0 }}>
            <View style={{ flexDirection: 'row', paddingVertical: 6 }}>
              {['At', 'Split', paceLabel, 'Clock'].map((h) => (
                <T key={h} muted style={{ flex: 1, fontSize: 12, fontWeight: '700' }}>{h}</T>
              ))}
            </View>
            {splits.map((r) => (
              <View
                key={r.at}
                accessible
                accessibilityLabel={`At ${r.label}: split ${r.split}, ${r.pace}, clock ${r.total}`}
                style={{ flexDirection: 'row', paddingVertical: 6, borderTopWidth: 1, borderColor: c.cardBorder }}
              >
                <T style={cell}>{r.label}</T>
                <T style={cell}>{r.split}</T>
                <T style={cell}>{r.pace}</T>
                <T style={[cell, { fontWeight: '700' }]}>{r.total}</T>
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  )
}
