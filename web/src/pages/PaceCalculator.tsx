// The pace calculator: time, distance or pace from the other two. The calculations are shared
// with mobile (packages/shared/src/training/paceCalculator.ts).
import { useEffect, useMemo, useState } from 'react'
import { Chip, InputAdornment, TextField } from '@mui/material'
import { useSearchParams } from 'react-router-dom'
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
  calcFromParams,
  calcInputs,
  calcPlaceholder,
  calcSamePace,
  calcSolveFor,
  calcSplits,
  calcStats,
  calcToParams,
  calculate,
  usesSpeed,
} from '@kinetic/shared/training/paceCalculator'
import type { CalcField, CalcSport } from '@kinetic/shared/training/paceCalculator'
import type { SplitStrategy } from '@kinetic/shared/goals/campaignTools'
import { sportLabel } from '@kinetic/shared/format/format'
import { Toggle } from '../components/ChartCard'
import { EmptyCard, Stat } from '../components/fields'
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
    </>
  )
}
