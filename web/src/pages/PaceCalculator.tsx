// The pace calculator: time, distance or pace from the other two. The calculations are shared
// with mobile (packages/shared/src/training/paceCalculator.ts).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Chip, InputAdornment, TextField } from '@mui/material'
import { useSearchParams } from 'react-router-dom'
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
  calcFromParams,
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
  calcToParams,
  calcTrainingPaces,
  calculate,
  usesSpeed,
} from '@kinetic/shared/training/paceCalculator'
import type { CalcField, CalcSport } from '@kinetic/shared/training/paceCalculator'
import type { SplitStrategy } from '@kinetic/shared/goals/campaignTools'
import { effortSport } from '@kinetic/shared/goals/campaignTools'
import type { BestEffortRow, Campaign, Goal } from '@kinetic/shared/core/types'
import { sportLabel } from '@kinetic/shared/format/format'
import { api, qs } from '../lib/api'
import { useLatestRequest } from '../lib/useLatestRequest'
import { Toggle } from '../components/ChartCard'
import { EmptyCard, SelectField, Stat } from '../components/fields'
import { GoalDialog } from '../components/GoalDialogs'
import { Icon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import '../styles/goals.css'

export function PaceCalculatorPage() {
  const [params, setParams] = useSearchParams()
  const [form, setForm] = useState(() => calcFromParams((key) => params.get(key)))
  const [strategy, setStrategy] = useState<SplitStrategy>('even')

  // Keep the calculation in the URL to bookmark or share, once typing pauses
  const wanted = new URLSearchParams(calcToParams(form)).toString()
  const current = params.toString()
  useEffect(() => {
    if (wanted === current) return
    const timer = setTimeout(() => setParams(wanted, { replace: true }), 400)
    return () => clearTimeout(timer)
  }, [wanted, current, setParams])

  const result = useMemo(() => calculate(form), [form])
  const splits = useMemo(() => (result ? calcSplits(result, strategy) : []), [result, strategy])
  const equivalents = useMemo(() => (result ? calcEquivalents(result) : []), [result])
  const trainingPaces = useMemo(() => (result ? calcTrainingPaces(result) : []), [result])

  // Best efforts and goals to fill in from; without them the calculator works the same
  const notify = useNotify()
  const [efforts, setEfforts] = useState<BestEffortRow[]>([])
  const [goals, setGoals] = useState<Goal[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [settingGoal, setSettingGoal] = useState(false)
  const latestEfforts = useLatestRequest()
  useEffect(() => {
    setEfforts([])
    latestEfforts(api.get<BestEffortRow[]>(`/best-efforts${qs({ sport: effortSport(form.sport) })}`).catch(() => []), setEfforts)
  }, [form.sport, latestEfforts])
  const loadGoals = useCallback(() => {
    api.get<Goal[]>('/goals').then(setGoals).catch(() => {})
    api.get<Campaign[]>('/campaigns').then(setCampaigns).catch(() => {})
  }, [])
  useEffect(loadGoals, [loadGoals])
  const sources = useMemo(() => calcSources(efforts, goals, form.sport), [efforts, goals, form.sport])
  const draft = useMemo(() => (result ? calcGoalDraft(result) : undefined), [result])

  const paceLabel = calcFieldLabel('pace', form.sport)

  return (
    <>
      <PageHeader icon="calculate" kicker="Plan" title="Pace calculator" subtitle="Fill in two of time, distance and pace to get the third." />

      <div className="card w-full column gap-4">
        <div className="row items-center gap-3">
          <Toggle<CalcSport>
            label="Sport"
            value={form.sport}
            onChange={(sport) => setForm(calcExample(sport, form.solve))}
            options={CALC_SPORTS.map((s) => [s, sportLabel(s)])}
          />
          <div className="row items-center gap-2">
            <span className="text-caption text-grey-6">Calculate</span>
            <Toggle<CalcField>
              label="Calculate"
              value={form.solve}
              onChange={(solve) => setForm(calcSolveFor(form, solve))}
              options={calcFieldOptions(form.sport)}
            />
          </div>
        </div>
        {sources.length > 0 && (
          <SelectField
            label="Fill in from"
            width="min(420px, 100%)"
            value={calcSourceKey(form, sources)}
            options={[['', 'A goal or best effort…'], ...sources.map((s): [string, string] => [s.key, s.label])]}
            onChange={(key) => {
              const source = sources.find((s) => s.key === key)
              if (source) setForm(calcFrom(form, source))
            }}
          />
        )}
        <div className="row w-full gap-3">
          {calcInputs(form.solve).map((field) => {
            const error = calcFieldError(form, field)
            const unit = calcFieldUnit(field, form.sport)
            return (
              <TextField
                key={field}
                label={calcFieldLabel(field, form.sport)}
                placeholder={calcPlaceholder(field, form.sport)}
                value={form[field]}
                onChange={(e) => setForm({ ...form, [field]: e.target.value })}
                error={!!error}
                helperText={error}
                sx={{ flex: '1 1 180px' }}
                slotProps={{
                  inputLabel: { shrink: true },
                  input: unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined,
                  // A decimal keyboard has no colon, so only for numbers
                  htmlInput: { inputMode: field === 'distance' || (field === 'pace' && usesSpeed(form.sport)) ? 'decimal' : 'text', autoComplete: 'off' },
                }}
              />
            )
          })}
        </div>
        {form.solve !== 'distance' && (
          <div className="row gap-2" role="group" aria-label="Common distances">
            {CALC_DISTANCES[form.sport].map((d) => {
              const text = calcDistanceText(d, form.sport)
              const on = form.distance === text
              return (
                <Chip
                  key={d}
                  size="small"
                  label={calcDistanceLabel(d, form.sport)}
                  color={on ? 'primary' : 'default'}
                  variant={on ? 'filled' : 'outlined'}
                  aria-pressed={on}
                  onClick={() => setForm({ ...form, distance: text })}
                />
              )
            })}
          </div>
        )}
        {result && (
          <div className="stat-grid" aria-live="polite">
            {calcStats(result, form.solve).map(([label, value], i) => (
              <Stat key={label} label={label} value={value} valueClass={i === 0 ? 'text-primary' : ''} />
            ))}
          </div>
        )}
        {result && (
          <Button variant="outlined" size="small" startIcon={<Icon name="sports_score" size={18} />} onClick={() => setSettingGoal(true)}>
            Set as goal
          </Button>
        )}
      </div>

      {!result && <EmptyCard icon="calculate">Fill in both fields to see the result.</EmptyCard>}
      {result && (
        <>
          <SectionHeading icon="straighten">{usesSpeed(form.sport) ? 'Same speed, other distances' : 'Same pace, other distances'}</SectionHeading>
          <div className="card w-full">
            <div className="stat-grid">
              {calcSamePace(result).map((row) => (
                <Stat key={row.meters} label={row.label} value={row.time} />
              ))}
            </div>
          </div>
        </>
      )}
      {result && form.sport === 'running' && equivalents.length === 0 && <div className="text-caption text-grey-6">{NO_EQUIVALENTS_NOTE}</div>}
      {equivalents.length > 0 && (
        <>
          <SectionHeading icon="emoji_events">Equivalent race times</SectionHeading>
          <div className="card w-full column gap-3">
            <div className="text-caption text-grey-6">{EQUIVALENT_NOTE}</div>
            <div className="stat-grid">
              {equivalents.map((row) => (
                <Stat
                  key={row.meters}
                  label={row.label}
                  value={
                    <>
                      {row.time}
                      <div className="text-caption text-grey-6">{row.pace}</div>
                    </>
                  }
                />
              ))}
            </div>
          </div>
          <SectionHeading icon="directions_run">Training paces</SectionHeading>
          <div className="card w-full column gap-3">
            <div className="text-caption text-grey-6">{TRAINING_PACES_NOTE}</div>
            <div className="pace-band w-full">
              <table className="w-full">
                <thead>
                  <tr>
                    <th>Run</th>
                    <th>Pace</th>
                    <th>For</th>
                  </tr>
                </thead>
                <tbody>
                  {trainingPaces.map((row) => (
                    <tr key={row.label}>
                      <td>{row.label}</td>
                      <td className="text-weight-bold" style={{ whiteSpace: 'nowrap' }}>{row.pace}</td>
                      <td>{row.use}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {splits.length > 0 && (
        <>
          <SectionHeading icon="timer">Splits</SectionHeading>
          <div className="card w-full column gap-3">
            <Toggle<SplitStrategy>
              label="Pacing"
              value={strategy}
              onChange={setStrategy}
              options={[
                ['even', 'Even'],
                ['negative', 'Negative split'],
              ]}
            />
            {strategy === 'negative' && (
              <div className="text-caption text-grey-6">Start about 2% slower than the average pace and finish about 2% faster.</div>
            )}
            <div className="pace-band w-full">
              <table className="w-full">
                <thead>
                  <tr>
                    <th>At</th>
                    <th>Split</th>
                    <th>{paceLabel}</th>
                    <th>Clock</th>
                  </tr>
                </thead>
                <tbody>
                  {splits.map((r) => (
                    <tr key={r.at}>
                      <td>{r.label}</td>
                      <td>{r.split}</td>
                      <td>{r.pace}</td>
                      <td className="text-weight-bold">{r.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <GoalDialog
        open={settingGoal}
        goal={null}
        draft={draft}
        campaigns={campaigns}
        onClose={() => setSettingGoal(false)}
        onSaved={(saved) => {
          notify(`Goal set: ${saved.name}`, 'success')
          loadGoals()
        }}
      />
    </>
  )
}
