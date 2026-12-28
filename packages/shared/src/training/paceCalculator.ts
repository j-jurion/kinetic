// The pace calculator: any one of time, distance and pace from the other two, the same pace
// over other distances, equivalent race times, training paces and the splits, filled in from a
// best effort or goal if wanted. Both apps' pages show what is computed here.

import type { BestEffortRow, Goal } from '../core/types'
import { DISTANCE_LABELS, formatDate, isSwimming } from '../format/format'
import { TIME_RULE, formatTimeInput, parseTimeInput } from '../format/time'
import { splitTable } from '../goals/campaignTools'
import type { SplitStrategy } from '../goals/campaignTools'
import { bestPerDistance, distanceInput, distanceUnit, paceUnit, parseDistanceInput } from '../goals/goals'
import type { GoalForm } from '../goals/goals'
import { vdot, vdotTime } from '../goals/predictionMethods'
import { paceRange, trainingPaces } from '../goals/profiles/running'
import { MIN_PREDICTION_SOURCE } from './performance'

export type CalcSport = 'running' | 'cycling' | 'swimming'
/** What is calculated from the other two. */
export type CalcField = 'time' | 'distance' | 'pace'

export const CALC_SPORTS: CalcSport[] = ['running', 'cycling', 'swimming']
const CALC_FIELDS: CalcField[] = ['time', 'distance', 'pace']

export interface CalcForm {
  sport: CalcSport
  solve: CalcField
  /** M:SS or H:MM:SS */
  time: string
  /** Kilometres; metres for swimming */
  distance: string
  /** M:SS per km (per 100 m for swimming); km/h for cycling */
  pace: string
}

/** Common distances per sport, in metres. */
export const CALC_DISTANCES: Record<CalcSport, number[]> = {
  running: [1000, 5000, 10000, 15000, 21097.5, 30000, 42195],
  cycling: [20000, 40000, 50000, 90000, 100000, 180000],
  swimming: [100, 200, 400, 750, 1500, 1900, 3800],
}

/** The longest distance to type, and to show splits for, in metres. */
const MAX_DISTANCE: Record<CalcSport, number> = { running: 1000000, cycling: 5000000, swimming: 100000 }

const MILE = 1609.344

const EXAMPLES: Record<CalcSport, Pick<CalcForm, 'time' | 'distance' | 'pace'>> = {
  running: { time: '50:00', distance: '10', pace: '5:00' },
  cycling: { time: '1:20:00', distance: '40', pace: '30' },
  swimming: { time: '30:00', distance: '1500', pace: '2:00' },
}

/** The form a sport starts with: an example that adds up. */
export const calcExample = (sport: CalcSport = 'running', solve: CalcField = 'pace'): CalcForm => ({ sport, solve, ...EXAMPLES[sport] })

/** Cycling goes by speed, the other sports by pace. */
export const usesSpeed = (sport: CalcSport) => sport === 'cycling'

export const calcFieldOptions = (sport: CalcSport): [CalcField, string][] => [
  ['pace', usesSpeed(sport) ? 'Speed' : 'Pace'],
  ['time', 'Time'],
  ['distance', 'Distance'],
]

export const calcFieldLabel = (field: CalcField, sport: CalcSport) => calcFieldOptions(sport).find(([f]) => f === field)![1]

/** The unit behind a field; none for a time. */
export function calcFieldUnit(field: CalcField, sport: CalcSport): string {
  if (field === 'time') return ''
  if (field === 'distance') return distanceUnit(sport)
  return usesSpeed(sport) ? 'km/h' : paceUnit(sport)
}

/** What a field expects, as its placeholder. */
export function calcPlaceholder(field: CalcField, sport: CalcSport): string {
  if (field === 'time') return 'H:MM:SS'
  return field === 'pace' && !usesSpeed(sport) ? 'M:SS' : EXAMPLES[sport][field]
}

/** The two fields to fill in, in the order they are shown. */
export const calcInputs = (solve: CalcField): CalcField[] => CALC_FIELDS.filter((f) => f !== solve)

export const calcDistanceLabel = (meters: number, sport: CalcSport) =>
  isSwimming(sport) ? `${Math.round(meters)} m` : (DISTANCE_LABELS[String(meters)] ?? `${Number((meters / 1000).toFixed(2))} km`)

export const calcDistanceText = (meters: number, sport: CalcSport) => distanceInput(meters, sport)

/** A time as shown: whole seconds, M:SS or H:MM:SS. */
export const clock = (seconds: number) => formatTimeInput(Math.round(seconds)) || '0:00'

const reference = (sport: CalcSport) => (isSwimming(sport) ? 100 : 1000)

/** Seconds per metre from a typed pace or speed. */
function parsePace(text: string, sport: CalcSport): number | null {
  if (usesSpeed(sport)) {
    const speed = Number(text.trim().replace(',', '.'))
    return text.trim() && Number.isFinite(speed) && speed > 0 ? 3.6 / speed : null
  }
  const seconds = parseTimeInput(text)
  return seconds ? seconds / reference(sport) : null
}

/** Why a field cannot be used; null when it can, or while it is empty. */
export function calcFieldError(form: CalcForm, field: CalcField): string | null {
  const text = form[field]
  if (!text.trim()) return null
  if (field === 'distance') {
    const meters = parseDistanceInput(text, form.sport)
    if (!meters) return 'Enter a distance above 0'
    const max = MAX_DISTANCE[form.sport]
    return meters > max ? `Use at most ${distanceInput(max, form.sport)} ${distanceUnit(form.sport)}` : null
  }
  if (field === 'pace' && usesSpeed(form.sport)) return parsePace(text, form.sport) ? null : 'Enter a speed above 0'
  const seconds = parseTimeInput(text)
  if (seconds === null) return TIME_RULE
  return seconds > 0 ? null : `Enter a ${field} above 0`
}

export interface CalcResult {
  sport: CalcSport
  meters: number
  seconds: number
}

/** The whole effort behind the two filled-in fields, unrounded; null while one is missing or wrong. */
export function calculate(form: CalcForm): CalcResult | null {
  const { sport, solve } = form
  if (calcInputs(solve).some((f) => !form[f].trim() || calcFieldError(form, f))) return null
  const seconds = parseTimeInput(form.time)
  const meters = parseDistanceInput(form.distance, sport)
  const pace = parsePace(form.pace, sport)
  if (solve === 'pace') return { sport, meters: meters!, seconds: seconds! }
  if (solve === 'time') return { sport, meters: meters!, seconds: meters! * pace! }
  return { sport, meters: seconds! / pace!, seconds: seconds! }
}

/**
 * The form with another field calculated. The one calculated so far is filled in with its
 * result, precise enough (hundredths of a second) to get back to the same numbers.
 */
export function calcSolveFor(form: CalcForm, solve: CalcField): CalcForm {
  const result = calculate(form)
  if (!result || solve === form.solve) return { ...form, solve }
  const { sport, meters, seconds } = result
  const solved = {
    time: () => formatTimeInput(seconds),
    distance: () => distanceInput(meters, sport),
    pace: () => (usesSpeed(sport) ? String(Number(((meters / seconds) * 3.6).toFixed(3))) : formatTimeInput((seconds / meters) * reference(sport))),
  }[form.solve]()
  return { ...form, solve, [form.solve]: solved }
}

const speedText = (meters: number, seconds: number, decimals = 2) => `${((meters / seconds) * 3.6).toFixed(decimals)} km/h`
const paceText = (meters: number, seconds: number, sport: CalcSport) =>
  `${clock((seconds / meters) * reference(sport))} ${paceUnit(sport)}`

/** The result as labelled numbers, the calculated one first. */
export function calcStats({ sport, meters, seconds }: CalcResult, solve: CalcField): [string, string][] {
  const speed: [string, string] = ['Speed', speedText(meters, seconds)]
  const pace: [string, string] = ['Pace', paceText(meters, seconds, sport)]
  const distance = isSwimming(sport) ? `${Math.round(meters)} m` : `${Number((meters / 1000).toFixed(3))} km`
  const main: Record<CalcField, [string, string]> = {
    pace: usesSpeed(sport) ? speed : pace,
    time: ['Time', clock(seconds)],
    distance: ['Distance', distance],
  }
  const stats = [main[solve], ...(['pace', 'time', 'distance'] as const).filter((f) => f !== solve).map((f) => main[f])]
  stats.push(usesSpeed(sport) ? pace : speed)
  if (sport === 'running') stats.push(['Pace per mile', `${clock((seconds / meters) * MILE)} /mi`])
  return stats
}

/** The time over the sport's common distances at the same pace. */
export const calcSamePace = ({ sport, meters, seconds }: CalcResult) =>
  CALC_DISTANCES[sport].map((d) => ({ meters: d, label: calcDistanceLabel(d, sport), time: clock((seconds / meters) * d) }))

// ── As a race: equivalent times and training paces ───────────────────────────

/** Longer runs are beyond what the VDOT formula was made for, in metres. */
const MAX_EQUIVALENT_SOURCE = 50000
/** Outside these values (slower than walking, faster than the world records) a VDOT means nothing. */
const VDOT_RANGE = [10, 90]

const EQUIVALENT_NOTE =
  'What you could race at other distances if this was an all-out effort, with Daniels’ VDOT formula: the longer the race, the slower the pace. It assumes you trained for the distance.'
export const TRAINING_PACES_NOTE =
  'From this effort as a race, worked out like the paces of your suggested week.'
const NO_EQUIVALENTS_NOTE = `Equivalent race times and training paces need a run of ${MIN_PREDICTION_SOURCE / 1000} to ${MAX_EQUIVALENT_SOURCE / 1000} km at a running pace.`

/** The VDOT of the effort as a race; null for other sports and efforts it says nothing about. */
export function calcVdot({ sport, meters, seconds }: CalcResult): number | null {
  if (sport !== 'running' || meters < MIN_PREDICTION_SOURCE || meters > MAX_EQUIVALENT_SOURCE) return null
  const value = vdot(meters, seconds)
  return value >= VDOT_RANGE[0] && value <= VDOT_RANGE[1] ? value : null
}

/** The race times worth as much as the effort, with their pace; none without a VDOT. */
export function calcEquivalents(result: CalcResult): { meters: number; label: string; time: string; pace: string }[] {
  const value = calcVdot(result)
  if (value === null) return []
  return CALC_DISTANCES.running
    .filter((d) => d >= MIN_PREDICTION_SOURCE)
    .map((d) => {
      const seconds = vdotTime(value, d)
      return { meters: d, label: calcDistanceLabel(d, 'running'), time: clock(seconds), pace: paceText(d, seconds, 'running') }
    })
}

/**
 * The times over other distances: what the effort is worth there as a race, or, where that
 * says nothing (other sports, sprints, ultras), the times at the same pace. The note tells which.
 */
export function calcOtherDistances(result: CalcResult): { note: string; rows: { meters: number; label: string; time: string; pace?: string }[] } {
  const equivalents = calcEquivalents(result)
  if (equivalents.length) return { note: EQUIVALENT_NOTE, rows: equivalents }
  const same = `Your time if you keep the same ${usesSpeed(result.sport) ? 'speed' : 'pace'}.`
  return { note: result.sport === 'running' ? `${same} ${NO_EQUIVALENTS_NOTE}` : same, rows: calcSamePace(result) }
}

/** The paces to train at after racing the effort, slowest first; none without a VDOT. */
export function calcTrainingPaces(result: CalcResult): { label: string; pace: string; use: string }[] {
  if (calcVdot(result) === null) return []
  const paces = trainingPaces((result.seconds / result.meters) * 1000, result.meters)
  return [
    { label: 'Recovery', pace: paceRange(...paces.recovery), use: 'The day after a hard session' },
    { label: 'Easy', pace: paceRange(...paces.easy), use: 'Most of your running, and long runs' },
    { label: 'Threshold', pace: paceRange(...paces.threshold), use: 'Tempo runs: what you could race for about an hour' },
    { label: 'Intervals', pace: paceRange(...paces.interval), use: 'Repeats of a few minutes at 5 km race pace' },
  ]
}

// ── From and to your own data ────────────────────────────────────────────────

/** A best effort or goal to fill the form in from. */
export interface CalcSource {
  key: string
  label: string
  meters: number
  seconds: number
}

/** The upcoming goals with a distance and target time, soonest first, then the best effort per distance. */
export function calcSources(efforts: BestEffortRow[], goals: Goal[], sport: CalcSport): CalcSource[] {
  const sports = sport === 'running' ? ['running', 'trail_running'] : [sport]
  const targets = goals
    .filter((g) => g.status === 'upcoming' && sports.includes(g.sport) && g.distance_meters && g.target_seconds)
    .sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))
    .map((g) => ({ key: `goal-${g.id}`, label: `Goal: ${g.name} · ${clock(g.target_seconds!)}`, meters: g.distance_meters!, seconds: g.target_seconds! }))
  const bests = [...bestPerDistance(efforts, sport)].map(([meters, e]) => ({
    key: `best-${meters}`,
    label: `Best ${calcDistanceLabel(meters, sport)} · ${clock(e.duration_seconds)} · ${formatDate(e.date)}`,
    meters,
    seconds: e.duration_seconds,
  }))
  return [...targets, ...bests]
}

const sourceFields = (source: CalcSource, sport: CalcSport) => ({
  time: formatTimeInput(source.seconds),
  distance: distanceInput(source.meters, sport),
})

/** The form for the pace of a best effort or goal. */
export const calcFrom = (form: CalcForm, source: CalcSource): CalcForm => ({ ...form, solve: 'pace', ...sourceFields(source, form.sport) })

/** The source the form still holds unchanged, or ''. */
export function calcSourceKey(form: CalcForm, sources: CalcSource[]): string {
  if (form.solve !== 'pace') return ''
  const match = sources.find((s) => {
    const fields = sourceFields(s, form.sport)
    return fields.time === form.time && fields.distance === form.distance
  })
  return match?.key ?? ''
}

/** What a new goal starts with: the calculated distance in the calculated time. */
export const calcGoalDraft = ({ sport, meters, seconds }: CalcResult): Partial<GoalForm> => ({
  sport,
  distance: distanceInput(meters, sport),
  target: formatTimeInput(Math.max(1, Math.round(seconds))),
})

// ── Splits ───────────────────────────────────────────────────────────────────

export interface CalcSplit {
  at: number
  label: string
  split: string
  pace: string
  total: string
}

/** The splits, as in a goal's pace band; none for a calculated distance too long to list. */
export function calcSplits({ sport, meters, seconds }: CalcResult, strategy: SplitStrategy): CalcSplit[] {
  if (meters > MAX_DISTANCE[sport]) return []
  const rows = splitTable({ sport, distance_meters: meters, target_seconds: seconds }, strategy)
  return rows.map((row, i) => {
    const length = row.at - (rows[i - 1]?.at ?? 0)
    return {
      at: row.at,
      label: row.label,
      split: clock(row.split),
      pace: usesSpeed(sport) ? speedText(length, row.split, 1) : paceText(length, row.split, sport),
      total: clock(row.total),
    }
  })
}

// ── In the URL ───────────────────────────────────────────────────────────────

/** The form as URL parameters: the sport, what is calculated and the two fields filled in. */
export function calcToParams(form: CalcForm): Record<string, string> {
  const params: Record<string, string> = { sport: form.sport, solve: form.solve }
  for (const field of calcInputs(form.solve)) params[field] = form[field]
  return params
}

/** The form from URL parameters; whatever is missing or unknown comes from the example. */
export function calcFromParams(get: (key: string) => string | null): CalcForm {
  const sport = CALC_SPORTS.find((s) => s === get('sport')) ?? 'running'
  const solve = CALC_FIELDS.find((f) => f === get('solve')) ?? 'pace'
  const form = calcExample(sport, solve)
  for (const field of calcInputs(solve)) form[field] = get(field) ?? form[field]
  return form
}
