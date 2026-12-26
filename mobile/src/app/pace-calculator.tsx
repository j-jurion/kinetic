// The pace calculator: time, distance or pace from the other two. The same as the web page
// (web/src/pages/PaceCalculator.tsx).
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { sportLabel } from '@kinetic/shared/format/format'
import { effortSport } from '@kinetic/shared/goals/campaignTools'
import type { SplitStrategy } from '@kinetic/shared/goals/campaignTools'
import type { BestEffortRow, Campaign, Goal } from '@kinetic/shared/core/types'
import {
  CALC_DISTANCES,
  CALC_SPORTS,
  EQUIVALENT_NOTE,
  NO_EQUIVALENTS_NOTE,
  TRAINING_PACES_NOTE,
  calcDistanceLabel,
  calcDistanceText,
  calcEquivalents,
  calcExample,
  calcFieldError,
  calcFieldLabel,
  calcFieldOptions,
  calcFieldUnit,
  calcFrom,
  calcGoalDraft,
  calcInputs,
  calcPlaceholder,
  calcSamePace,
  calcSolveFor,
  calcSourceKey,
  calcSources,
  calcSplits,
  calcStats,
  calcTrainingPaces,
  calculate,
  usesSpeed,
} from '@kinetic/shared/training/paceCalculator'
import type { CalcField, CalcSport } from '@kinetic/shared/training/paceCalculator'
import { useNotify } from '../components/Notify'
import { GoalSheet } from '../components/goals/GoalSheets'
import { useApi } from '../lib/useApi'
import { Button, Caption, Card, CardTitle, Empty, Field, FilterRow, PageHeader, Screen, SectionHeading, Select, Stat, StatGrid, T, Toggle, useColors } from '../components/ui'

export default function PaceCalculatorScreen() {
  const c = useColors()
  const [form, setForm] = useState(() => calcExample())
  const [strategy, setStrategy] = useState<SplitStrategy>('even')
  const result = useMemo(() => calculate(form), [form])
  const splits = useMemo(() => (result ? calcSplits(result, strategy) : []), [result, strategy])
  const equivalents = useMemo(() => (result ? calcEquivalents(result) : []), [result])
  const trainingPaces = useMemo(() => (result ? calcTrainingPaces(result) : []), [result])

  // Best efforts and goals to fill in from; without them the calculator works the same
  const notify = useNotify()
  const [settingGoal, setSettingGoal] = useState(false)
  const { data: efforts } = useApi<BestEffortRow[]>(`/best-efforts?sport=${encodeURIComponent(effortSport(form.sport))}`)
  const goals = useApi<Goal[]>('/goals')
  const { data: campaigns } = useApi<Campaign[]>('/campaigns')
  // While another sport's efforts load, the previous ones are still there
  const sources = useMemo(
    () => calcSources((efforts ?? []).filter((e) => effortSport(e.sport) === effortSport(form.sport)), goals.data ?? [], form.sport),
    [efforts, goals.data, form.sport],
  )
  const draft = useMemo(() => (result ? calcGoalDraft(result) : undefined), [result])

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
        {sources.length > 0 && (
          <FilterRow>
            <Select<string>
              label="Fill in from"
              value={calcSourceKey(form, sources)}
              options={[['', 'A goal or best effort…'], ...sources.map((s): [string, string] => [s.key, s.label])]}
              onChange={(key) => {
                const source = sources.find((s) => s.key === key)
                if (source) setForm(calcFrom(form, source))
              }}
            />
          </FilterRow>
        )}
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
        {result && <Button title="Set as goal" icon="sports_score" variant="outlined" onPress={() => setSettingGoal(true)} />}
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
      {result && form.sport === 'running' && equivalents.length === 0 && <Caption>{NO_EQUIVALENTS_NOTE}</Caption>}
      {equivalents.length > 0 && (
        <>
          <SectionHeading icon="emoji_events" title="Equivalent race times" caption={EQUIVALENT_NOTE} />
          <Card>
            <StatGrid>
              {equivalents.map((row) => (
                <Stat key={row.meters} label={row.label} value={row.time} hint={row.pace} />
              ))}
            </StatGrid>
          </Card>
          <SectionHeading icon="directions_run" title="Training paces" caption={TRAINING_PACES_NOTE} />
          <Card style={{ gap: 0 }}>
            {trainingPaces.map((row, i) => (
              <View
                key={row.label}
                accessible
                accessibilityLabel={`${row.label}, ${row.pace}. ${row.use}`}
                style={{ paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderColor: c.cardBorder }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T>{row.label}</T>
                  <T style={{ fontWeight: '700' }}>{row.pace}</T>
                </View>
                <Caption>{row.use}</Caption>
              </View>
            ))}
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

      <GoalSheet
        visible={settingGoal}
        goal={null}
        draft={draft}
        campaigns={campaigns ?? []}
        onClose={() => setSettingGoal(false)}
        onSaved={(saved) => {
          notify(`Goal set: ${saved.name}`, 'success')
          goals.reload()
        }}
      />
    </Screen>
  )
}
