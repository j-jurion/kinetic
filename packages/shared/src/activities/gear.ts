// Gear (shoes, bikes, other equipment): labels and the wear figures both apps show.
import { formatDate, sportLabel } from '../format/format'
import type { Gear, GearKind } from '../core/types'

export const GEAR_KINDS: [GearKind, string, string][] = [
  // [kind, label, Material icon]
  ['shoes', 'Shoes', 'directions_run'],
  ['bike', 'Bike', 'directions_bike'],
  ['other', 'Other', 'backpack'],
]

export const gearKindLabel = (kind: string) => GEAR_KINDS.find(([k]) => k === kind)?.[1] ?? 'Gear'
export const gearIcon = (kind: string) => GEAR_KINDS.find(([k]) => k === kind)?.[2] ?? 'backpack'

/** The replacement distance usually suggested for a new piece of gear, in metres. */
export const SUGGESTED_MAX_METERS: Record<GearKind, number | null> = { shoes: 700_000, bike: null, other: null }

/** "Nike Pegasus 40", or '' without brand and model. */
export const brandModel = (g: Pick<Gear, 'brand' | 'model'>) => [g.brand, g.model].filter(Boolean).join(' ')

/** Whole kilometres, e.g. "1,234 km"; tenths below 10 km. */
export function gearKm(meters: number): string {
  const km = meters / 1000
  return `${(km < 10 ? Math.round(km * 10) / 10 : Math.round(km)).toLocaleString('en')} km`
}

export type WearLevel = 'ok' | 'warn' | 'over'

/** How far the gear is through its replacement distance (null without one). */
export function wear(g: Pick<Gear, 'distance_meters' | 'max_distance_meters'>): { fraction: number; level: WearLevel } | null {
  if (!g.max_distance_meters) return null
  const fraction = g.distance_meters / g.max_distance_meters
  return { fraction, level: fraction >= 1 ? 'over' : fraction >= 0.8 ? 'warn' : 'ok' }
}

/** "540 of 700 km" or "120 km over 700 km" for the wear bar. */
export function wearLabel(g: Pick<Gear, 'distance_meters' | 'max_distance_meters'>): string | null {
  if (!g.max_distance_meters) return null
  const over = g.distance_meters - g.max_distance_meters
  return over > 0
    ? `${gearKm(over)} past ${gearKm(g.max_distance_meters)}`
    : `${gearKm(g.max_distance_meters - g.distance_meters)} left of ${gearKm(g.max_distance_meters)}`
}

/** "12 activities · last used 3 Jan 2026" under a gear name. */
export function gearUseLabel(g: Pick<Gear, 'activity_count' | 'last_used'>): string {
  if (!g.activity_count) return 'Not used yet'
  const count = `${g.activity_count.toLocaleString('en')} ${g.activity_count === 1 ? 'activity' : 'activities'}`
  return g.last_used ? `${count} · last used ${formatDate(g.last_used)}` : count
}

/** "Default for Running, Trail Running", or '' when it is no sport's default. */
export function defaultForLabel(g: Pick<Gear, 'sports' | 'retired'>): string {
  if (g.retired || !g.sports.length) return ''
  return `Default for ${g.sports.map(sportLabel).join(', ')}`
}

/** Gear for a picker: active gear first (gear for the sport before the rest), then retired. */
export function gearChoices(gear: Gear[], sport: string, selectedId?: number | null): Gear[] {
  const rank = (g: Gear) => (g.retired ? 2 : g.sports.includes(sport) || g.kind === kindForSport(sport) ? 0 : 1)
  return gear
    .filter((g) => !g.retired || g.id === selectedId)
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
}

/** The kind of gear a sport is usually done with. */
export function kindForSport(sport: string): GearKind {
  if (['running', 'trail_running', 'hiking', 'walking'].includes(sport)) return 'shoes'
  if (sport === 'cycling') return 'bike'
  return 'other'
}

export interface GearFormValues {
  name: string
  kind: GearKind
  brand: string
  model: string
  sports: string[]
  /** Kilometres, as typed. */
  startKm: string
  maxKm: string
  retired: boolean
  notes: string
}

export function gearForm(g: Partial<Gear> | null): GearFormValues {
  const kind = g?.kind ?? 'shoes'
  const toKm = (m: number | null | undefined) => (m ? String(Math.round(m / 100) / 10) : '')
  return {
    name: g?.name ?? '',
    kind,
    brand: g?.brand ?? '',
    model: g?.model ?? '',
    sports: g?.sports ?? (g?.id ? [] : kind === 'shoes' ? ['running'] : kind === 'bike' ? ['cycling'] : []),
    startKm: toKm(g?.start_distance_meters),
    maxKm: g?.id ? toKm(g.max_distance_meters) : toKm(SUGGESTED_MAX_METERS[kind]),
    retired: g?.retired ?? false,
    notes: g?.notes ?? '',
  }
}

/** The request body for saving the gear form, or an error message. */
export function gearPayload(form: GearFormValues): { payload: Record<string, unknown> } | { error: string } {
  if (!form.name.trim()) return { error: 'Name is required' }
  const km = (text: string) => (text.trim() === '' ? null : Number(text.replace(',', '.')))
  const start = km(form.startKm)
  const max = km(form.maxKm)
  if ((start !== null && !(start >= 0)) || (max !== null && !(max > 0))) return { error: 'Distances must be positive numbers of km' }
  return {
    payload: {
      name: form.name.trim(),
      kind: form.kind,
      brand: form.brand.trim() || null,
      model: form.model.trim() || null,
      sports: form.sports,
      start_distance_meters: start === null ? 0 : Math.round(start * 1000),
      max_distance_meters: max === null ? null : Math.round(max * 1000),
      retired: form.retired,
      notes: form.notes.trim() || null,
    },
  }
}
