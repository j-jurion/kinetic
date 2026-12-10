// How speed follows fitness (CTL): the part of the fitness model that predictions and
// projections share. fitnessProjection.ts learns the gain per account; predictions without
// that history use DEFAULT_GAIN.

/** Fitness at which the benefit of more fitness has run 63% of its course: gains diminish. */
export const FITNESS_SATURATION = 80
/** Speed gain per unit of fitness benefit (log of time) without own history: about 5% from CTL 30 to 60. */
export const DEFAULT_GAIN = 0.003
/** The most fitness changes a time, faster or slower. */
export const MAX_CHANGE = 0.08
/** Days over which fitness is averaged (as training.ts). */
const FITNESS_DAYS = 42

/** What fitness is worth for speed: rises with CTL, less and less (saturating at FITNESS_SATURATION). */
export const fitnessBenefit = (ctl: number) => FITNESS_SATURATION * (1 - Math.exp(-Math.max(0, ctl) / FITNESS_SATURATION))

/** Factor on a time for going from one fitness to another: below 1 is faster, within MAX_CHANGE. */
export function fitnessFactor(gain: number, ctlFrom: number, ctlTo: number): number {
  const factor = Math.exp(-gain * (fitnessBenefit(ctlTo) - fitnessBenefit(ctlFrom)))
  return Math.min(1 + MAX_CHANGE, Math.max(1 - MAX_CHANGE, factor))
}

const pad = (n: number) => String(n).padStart(2, '0')
const key = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/**
 * Fitness on the morning of each day (key "YYYY-MM-DD"), from the first activity up to `until`:
 * the load of the days before, as fitnessSeries in training.ts works it out. Multisport legs
 * (with a parent) count through their event.
 */
export function morningFitness(
  activities: { date: string; load?: number; parent_id?: number | null }[],
  until: Date,
  parse: (s: string) => Date | null,
): Map<string, number> {
  const loads = new Map<string, number>()
  let first: Date | null = null
  for (const a of activities) {
    if (a.parent_id !== null && a.parent_id !== undefined) continue
    const d = parse(a.date)
    if (!d) continue
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate())
    loads.set(key(day), (loads.get(key(day)) ?? 0) + (a.load || 0))
    if (!first || day < first) first = day
  }
  const ctl = new Map<string, number>()
  if (!first) return ctl
  let x = 0
  for (let d = first; d <= until; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    ctl.set(key(d), x)
    x += ((loads.get(key(d)) ?? 0) - x) / FITNESS_DAYS
  }
  return ctl
}
