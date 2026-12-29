// Goals and campaigns: forms, labels, countdowns, weekly totals and the campaigns timeline,
// shared by the web and mobile apps. The API is in app/routes/campaigns.py.

import { distanceLabel, formatDate, formatDuration, formatPace, isSwimming, parseDate, parseDateInput, sportLabel } from '../format/format'
import { formatTimeInput, isValidTime, parseTimeInput, TIME_RULE } from '../format/time'
import { DISCIPLINES, addDays, discipline, isMultisport, mondayOf, startOfDay, weeksBetween } from '../training/training'
import type { Discipline } from '../training/training'
import type { Activity, BestEffortRow, Campaign, Goal, GoalKind, GoalLeg, GoalPriority, GoalRecord, GoalStatus } from '../core/types'

// ── Labels ───────────────────────────────────────────────────────────────────

export const GOAL_STATUS_LABELS: Record<GoalStatus, string> = {
  upcoming: 'Upcoming',
  awaiting: 'Awaiting race',
  achieved: 'Achieved',
  missed: 'Missed',
  done: 'Finished',
}

export const GOAL_KIND_LABELS: Record<GoalKind, string> = { race: 'Race', pr: 'New best effort' }

/** Records a new best effort can beat instead of a time, as on the Best Efforts page. */
export const GOAL_RECORDS: GoalRecord[] = ['elevation', 'distance']
export const GOAL_RECORD_LABELS: Record<GoalRecord, string> = { elevation: 'Most elevation', distance: 'Longest activity' }
/** The activity field each record is about. */
export const GOAL_RECORD_FIELDS: Record<GoalRecord, 'elevation_gain_meters' | 'distance_meters'> = {
  elevation: 'elevation_gain_meters',
  distance: 'distance_meters',
}

/** The colours of B and C goals, as medals (A takes the app's own colour). */
export const PRIORITY_COLORS: Record<'B' | 'C', string> = { B: '#8e99a6', C: '#b07a4a' }

/** B and C goals where only A goals carry a colour: on the timeline and on upcoming goal cards (--timeline-minor on web). */
export const MINOR_GOAL_COLOR = '#9ca3af'

export const PRIORITY_LABELS: Record<GoalPriority, string> = {
  A: 'A — main goal',
  B: 'B — important',
  C: 'C — tune-up',
}

/** Standard distances of PR goals: the best-effort distances (app/fit/fit_parser.py). */
const RUNNING_PR_DISTANCES = [1000, 5000, 10000, 15000, 21097.5, 30000, 42195]
export const PR_DISTANCES: Record<string, number[]> = {
  running: RUNNING_PR_DISTANCES,
  trail_running: RUNNING_PR_DISTANCES,
  cycling: [1000, 5000, 10000, 20000, 40000, 50000, 100000],
  swimming: [100, 200, 400, 800, 1500, 3000],
}

/** Common race distances to pick from, per sport: [label, metres]. */
export const RACE_PRESETS: Record<string, [string, number][]> = {
  running: [
    ['5 km', 5000],
    ['10 km', 10000],
    ['Half marathon', 21097.5],
    ['Marathon', 42195],
  ],
  cycling: [
    ['40 km', 40000],
    ['100 km', 100000],
    ['160 km', 160000],
  ],
  swimming: [
    ['1500 m', 1500],
    ['3.8 km', 3800],
  ],
}

const swimBikeRun = (swim: number, bike: number, run: number): GoalLeg[] => [
  { sport: 'swimming', distance_meters: swim },
  { sport: 'cycling', distance_meters: bike },
  { sport: 'running', distance_meters: run },
]
const runBikeRun = (first: number, bike: number, second: number): GoalLeg[] => [
  { sport: 'running', distance_meters: first },
  { sport: 'cycling', distance_meters: bike },
  { sport: 'running', distance_meters: second },
]

/** Common multisport races to pick from, per sport: [label, legs]. */
export const LEG_PRESETS: Record<string, [string, GoalLeg[]][]> = {
  triathlon: [
    ['Sprint', swimBikeRun(750, 20000, 5000)],
    ['Olympic', swimBikeRun(1500, 40000, 10000)],
    ['Half (70.3)', swimBikeRun(1900, 90000, 21100)],
    ['Full (140.6)', swimBikeRun(3800, 180000, 42200)],
  ],
  duathlon: [
    ['Sprint', runBikeRun(5000, 20000, 2500)],
    ['Standard', runBikeRun(10000, 40000, 5000)],
  ],
}

/**
 * Why goals could not be loaded, for the page to say. A 404 on the list means the server
 * predates goals: a web preview talks to the production API, which may not have them yet.
 */
export function goalsLoadError(error: { status?: number; message?: string }): string {
  if (error.status === 404) {
    return 'The server does not know about goals yet: it runs an older version than this page. Goals work once the server is updated.'
  }
  return `Goals could not be loaded${error.message ? `: ${error.message}` : ''}.`
}

/** "Road to Rotterdam Marathon": the default name of a campaign towards a goal. */
export const roadToName = (goal: Pick<Goal, 'name'>) => `Road to ${goal.name}`

/** The goal a campaign is named after: the highest priority, then the soonest. */
export function mainGoal<T extends Pick<Goal, 'priority' | 'date'>>(goals: T[]): T | null {
  return [...goals].sort((a, b) => a.priority.localeCompare(b.priority) || (a.date ?? '9').localeCompare(b.date ?? '9'))[0] ?? null
}

// ── Times and paces ──────────────────────────────────────────────────────────

/** Distances are typed in metres for swimming, in kilometres for every other sport. */
export const distanceUnit = (sport: string) => (isSwimming(sport) ? 'm' : 'km')
export const paceUnit = (sport: string) => (isSwimming(sport) ? '/100m' : '/km')
const paceReference = (sport: string) => (isSwimming(sport) ? 100 : 1000)

export function distanceInput(meters: number | null, sport: string): string {
  if (!meters) return ''
  return isSwimming(sport) ? String(Math.round(meters)) : String(+(meters / 1000).toFixed(4))
}

export function parseDistanceInput(text: string, sport: string): number | null {
  const value = Number(text.trim().replace(',', '.'))
  if (!text.trim() || !Number.isFinite(value) || value <= 0) return null
  return isSwimming(sport) ? value : value * 1000
}

// ── Legs of a multisport race ────────────────────────────────────────────────

/** A leg as typed: its distance in km, or m for swimming. */
export interface LegInput {
  sport: string
  distance: string
}

/** The sports of a new goal's legs. */
const LEG_SPORTS: Record<string, string[]> = {
  triathlon: ['swimming', 'cycling', 'running'],
  duathlon: ['running', 'cycling', 'running'],
  multisport: ['cycling', 'running'],
}
/** The sports a leg of a multisport race may be in. */
export const LEG_SPORT_CHOICES = ['swimming', 'cycling', 'running', 'trail_running', 'hiking', 'walking', 'other']
/** As the API takes them. */
export const MIN_LEGS = 2
export const MAX_LEGS = 12

/** Whether a race in this sport has legs to add, take away and change; a triathlon and duathlon have fixed ones. */
export const legsAreFree = (sport: string) => sport === 'multisport'

const legsTotal = (legs: GoalLeg[]) => legs.reduce((sum, leg) => sum + leg.distance_meters, 0)
const legInputs = (legs: GoalLeg[]): LegInput[] => legs.map((l) => ({ sport: l.sport, distance: distanceInput(l.distance_meters, l.sport) }))
const emptyLegs = (sport: string): LegInput[] => (LEG_SPORTS[sport] ?? []).map((s) => ({ sport: s, distance: '' }))

/**
 * The legs of a race goal: its own, or for a goal with only a total (set before goals had
 * legs) those of the common race with that total. Null when it has none.
 */
export function goalLegs(goal: Pick<Goal, 'sport' | 'distance_meters'> & { kind?: GoalKind; legs?: GoalLeg[] | null }): GoalLeg[] | null {
  if (!isMultisport(goal.sport) || goal.kind === 'pr') return null
  if (goal.legs?.length) return goal.legs
  const total = goal.distance_meters
  return (total && LEG_PRESETS[goal.sport]?.find(([, legs]) => Math.abs(legsTotal(legs) - total) < 0.5)?.[1]) || null
}

const LEG_NAMES: Record<string, string> = { swimming: 'Swim', cycling: 'Bike', running: 'Run' }

/** What each leg is called, numbered when a name comes back: "Run 1", "Bike", "Run 2". */
export function legNames(legs: Pick<GoalLeg, 'sport'>[]): string[] {
  const names = legs.map((l) => LEG_NAMES[l.sport] ?? sportLabel(l.sport))
  return names.map((name, i) =>
    names.filter((n) => n === name).length > 1 ? `${name} ${names.slice(0, i + 1).filter((n) => n === name).length}` : name,
  )
}

/** "500 m" in the water, "7.7 km" on land. */
const legDistanceText = (leg: GoalLeg) =>
  isSwimming(leg.sport) ? `${Math.round(leg.distance_meters)} m` : `${+(leg.distance_meters / 1000).toFixed(1)} km`

/** "Swim 500 m, bike 30 km, run 7.7 km" */
export function legsText(legs: GoalLeg[]): string {
  const names = legNames(legs)
  const text = legs.map((l, i) => `${names[i]} ${legDistanceText(l)}`.toLowerCase()).join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** The legs typed in a form, or null while one has no distance. */
export function parseLegs(legs: LegInput[]): GoalLeg[] | null {
  const parsed = legs.map((l) => ({ sport: l.sport, distance_meters: parseDistanceInput(l.distance, l.sport) }))
  return parsed.length && parsed.every((l): l is GoalLeg => l.distance_meters !== null) ? parsed : null
}

/** Whether a form is of a race with legs. */
export const hasLegs = (form: Pick<GoalForm, 'kind' | 'sport'>) => form.kind === 'race' && isMultisport(form.sport)

/** The form with the legs of a common race. */
export const pickLegs = (form: GoalForm, legs: GoalLeg[]): GoalForm => ({ ...form, legs: legInputs(legs) })

/** Whether the form's legs are those of a common race. */
export function legsPicked(form: Pick<GoalForm, 'legs'>, preset: GoalLeg[]): boolean {
  const legs = parseLegs(form.legs)
  return !!legs && legs.length === preset.length && legs.every((l, i) => l.sport === preset[i].sport && Math.abs(l.distance_meters - preset[i].distance_meters) < 0.5)
}

/** The form with one leg changed; a distance already typed is kept in the new sport's unit. */
export function changeLeg(form: GoalForm, index: number, change: Partial<LegInput>): GoalForm {
  return {
    ...form,
    legs: form.legs.map((leg, i) => {
      if (i !== index) return leg
      const next = { ...leg, ...change }
      if (change.sport && change.distance === undefined && distanceUnit(change.sport) !== distanceUnit(leg.sport)) {
        next.distance = distanceInput(parseDistanceInput(leg.distance, leg.sport), change.sport)
      }
      return next
    }),
  }
}

/** The form with a leg more, in another sport than the last one. */
export function addLeg(form: GoalForm): GoalForm {
  const last = form.legs[form.legs.length - 1]?.sport
  return { ...form, legs: [...form.legs, { sport: last === 'running' ? 'cycling' : 'running', distance: '' }] }
}

export const removeLeg = (form: GoalForm, index: number): GoalForm => ({ ...form, legs: form.legs.filter((_, i) => i !== index) })

/** The distance of a form in metres: the sum of its legs, or the one typed; null without. */
export function formMeters(form: Pick<GoalForm, 'kind' | 'sport' | 'legs' | 'distance'>): number | null {
  const legs = hasLegs(form) ? parseLegs(form.legs) : null
  return legs ? legsTotal(legs) : parseDistanceInput(form.distance, form.sport)
}

/** What to show under the legs: their total, or what is still missing. */
export function legsTotalText(form: Pick<GoalForm, 'kind' | 'sport' | 'legs' | 'distance'>): string {
  const meters = formMeters(form)
  const total = meters ? `${+(meters / 1000).toFixed(2)} km` : null
  if (parseLegs(form.legs)) return `Total ${total}`
  return total ? `Total ${total}, without its legs yet: fill them in` : 'Fill in the distance of each leg'
}

/** The form for another sport. A multisport race has legs in place of a distance, so neither carries over. */
export function pickSport(form: GoalForm, sport: string): GoalForm {
  let next = form
  if (sport !== form.sport && (isMultisport(sport) || isMultisport(form.sport))) {
    // A race with legs has no pace
    next = { ...switchTargetMode(form, 'time'), distance: '', legs: legsAreFree(sport) && form.legs.length ? form.legs : emptyLegs(sport) }
  }
  return form.kind === 'pr' ? bestEffortPick(next, sport) : { ...next, sport, exactSeconds: null }
}

// ── Target times and paces ───────────────────────────────────────────────────

/** The target time from a pace (M:SS per km, or per 100 m for swimming) over a distance. */
export function timeFromPace(pace: string, meters: number, sport: string): number | null {
  const seconds = parseTimeInput(pace)
  return seconds === null ? null : Math.round((seconds * meters) / paceReference(sport))
}

/** The pace of a time over a distance, as typed: M:SS. */
export function paceFromTime(seconds: number, meters: number, sport: string): string {
  return formatTimeInput(Math.round((seconds * paceReference(sport)) / meters))
}

/** The target pace of a goal, e.g. "4:37 /km", or null without a target or distance, and for a multisport race: its legs differ too much. */
export function targetPace(goal: Pick<Goal, 'target_seconds' | 'distance_meters' | 'sport'>): string | null {
  if (!goal.target_seconds || !goal.distance_meters || isMultisport(goal.sport)) return null
  return formatPace(goal.distance_meters, goal.target_seconds, goal.sport)
}

/** A difference in time with its sign: "+2:31", "−0:45", "+1h 02m 10s". */
export function signedDuration(seconds: number): string {
  const sign = seconds > 0 ? '+' : seconds < 0 ? '−' : '±'
  return `${sign}${formatDuration(Math.abs(Math.round(seconds)))}`
}

/** How far the result is from the target (negative is faster), or null. */
export function targetMargin(goal: Pick<Goal, 'target_seconds' | 'result_seconds'>): number | null {
  if (goal.target_seconds == null || goal.result_seconds == null) return null
  return goal.result_seconds - goal.target_seconds
}

/** "Marathon · 12-04-2026 · Rotterdam": what a goal is, in one line. */
export function goalSummary(
  goal: Pick<Goal, 'distance_meters' | 'sport' | 'date' | 'location' | 'kind'> & { record?: GoalRecord | null; legs?: GoalLeg[] | null },
): string {
  const legs = goalLegs(goal)
  return [
    goal.record ? GOAL_RECORD_LABELS[goal.record] : legs ? legsText(legs) : goal.distance_meters ? distanceLabel(goal.distance_meters, goal.sport) : '',
    goal.date ? (goal.kind === 'pr' ? `by ${formatDate(goal.date)}` : formatDate(goal.date)) : '',
    goal.location ?? '',
  ]
    .filter(Boolean)
    .join(' · ')
}

// ── Countdowns ───────────────────────────────────────────────────────────────

const DAY_MS = 24 * 3600 * 1000

/** Calendar days from today to a date (negative when it has passed). */
export function daysUntil(date: string, today = new Date()): number {
  const day = parseDate(date)
  if (!day) return 0
  return Math.round((startOfDay(day).getTime() - startOfDay(today).getTime()) / DAY_MS)
}

/** "Today", "Tomorrow", "in 12 days", "in 7 weeks", "3 days ago". */
export function countdownText(days: number): string {
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days === -1) return 'Yesterday'
  if (days < 0) return `${-days} days ago`
  if (days < 14) return `in ${days} days`
  return `in ${Math.floor(days / 7)} weeks`
}

/** The goals to show first: the next A goal, and an open goal that comes before it. */
export function nextGoals(goals: Goal[], today = new Date()): { main: Goal | null; sooner: Goal | null } {
  const open = goals
    .filter((g) => g.status === 'upcoming' && (!g.date || daysUntil(g.date, today) >= 0))
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || a.priority.localeCompare(b.priority))
  const main = open.find((g) => g.priority === 'A') ?? open[0] ?? null
  const sooner = main ? (open.find((g) => g !== main && g.date && main.date && g.date < main.date) ?? null) : null
  return { main, sooner }
}

/** "Anna", "Anna and Bob", "Anna, Bob and Chris". */
export function namesText(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '')
}

/** "Week 9 of 16": where an activity falls in a campaign. */
export const campaignWeekText = (c: { week: number; weeks: number }) => `Week ${c.week} of ${c.weeks}`

// ── Campaign period ──────────────────────────────────────────────────────────

export type CampaignState = 'upcoming' | 'active' | 'finished'

export interface CampaignPeriod {
  state: CampaignState
  totalDays: number
  totalWeeks: number
  /** Days done, from 0 before the start to totalDays after the end. */
  elapsedDays: number
  /** The week the campaign is in, 1 to totalWeeks (1 before the start, the last after it). */
  week: number
  /** Share of the period done, 0–1. */
  fraction: number
  /** Days until the last day (0 on it); negative once finished. */
  daysLeft: number
  /** Days until the first day (0 on it); negative once started. */
  daysToStart: number
}

/**
 * The Monday campaign week `week` (1-based) starts on. Campaign weeks run Monday to Sunday:
 * week 1 is the week of the first day, so it may start before the campaign does (and the last
 * week may end after it).
 */
export function campaignWeekStart(campaign: Pick<Campaign, 'start_date'>, week = 1, today = new Date()): Date {
  return addDays(mondayOf(startOfDay(parseDate(campaign.start_date) ?? today)), (week - 1) * 7)
}

/** The campaign week (1-based, Monday to Sunday) a day falls in: below 1 before the first week. */
export function campaignWeekOf(campaign: Pick<Campaign, 'start_date'>, day: Date): number {
  return weeksBetween(campaignWeekStart(campaign, 1, day), mondayOf(startOfDay(day))) + 1
}

export function campaignPeriod(campaign: Pick<Campaign, 'start_date' | 'end_date'>, today = new Date()): CampaignPeriod {
  const start = startOfDay(parseDate(campaign.start_date) ?? today)
  const end = startOfDay(parseDate(campaign.end_date) ?? today)
  const now = startOfDay(today)
  const totalDays = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1
  // Weeks run Monday to Sunday, from the week of the first day to the week of the last
  const totalWeeks = Math.max(1, weeksBetween(mondayOf(start), mondayOf(end)) + 1)
  const sinceStart = Math.round((now.getTime() - start.getTime()) / DAY_MS)
  const elapsedDays = Math.min(totalDays, Math.max(0, sinceStart))
  const state: CampaignState = sinceStart < 0 ? 'upcoming' : sinceStart >= totalDays ? 'finished' : 'active'
  const within = now < start ? start : now > end ? end : now
  return {
    state,
    totalDays,
    totalWeeks,
    elapsedDays,
    week: Math.min(totalWeeks, Math.max(1, weeksBetween(mondayOf(start), mondayOf(within)) + 1)),
    fraction: totalDays > 0 ? elapsedDays / totalDays : 0,
    daysLeft: Math.round((end.getTime() - now.getTime()) / DAY_MS),
    daysToStart: -sinceStart,
  }
}

/** "Starts in 3 weeks", "Week 9 of 16", "Finished". */
export function campaignStateText(period: CampaignPeriod): string {
  if (period.state === 'upcoming') return `Starts ${countdownText(period.daysToStart).replace(/^T/, 't')}`
  if (period.state === 'finished') return 'Finished'
  return `Week ${period.week} of ${period.totalWeeks}`
}

export interface CampaignWeek {
  start: Date
  /** 1-based week of the campaign. */
  number: number
  seconds: number
  meters: number
  count: number
  /** Seconds per discipline. */
  disciplines: Record<Discipline, number>
  /** The week today is in. */
  current: boolean
  /** Starts after today. */
  future: boolean
}

/**
 * Weekly totals of a campaign's activities, a week running Monday to Sunday from the week of
 * the campaign's first day (campaignWeekStart). Excluded activities are left out; weeks after
 * today are included, empty.
 */
export function campaignWeeks(
  campaign: Pick<Campaign, 'start_date' | 'end_date'>,
  activities: (Pick<Activity, 'date' | 'sport' | 'duration_seconds' | 'distance_meters'> & { excluded?: boolean })[],
  today = new Date(),
): CampaignWeek[] {
  const start = campaignWeekStart(campaign, 1, today)
  const { totalWeeks } = campaignPeriod(campaign, today)
  const now = startOfDay(today)
  const weeks: CampaignWeek[] = []
  for (let i = 0; i < totalWeeks; i++) {
    const weekStartDay = addDays(start, i * 7)
    weeks.push({
      start: weekStartDay,
      number: i + 1,
      seconds: 0,
      meters: 0,
      count: 0,
      disciplines: Object.fromEntries(DISCIPLINES.map((d) => [d, 0])) as Record<Discipline, number>,
      current: now >= weekStartDay && now < addDays(weekStartDay, 7),
      future: weekStartDay > now,
    })
  }
  for (const a of activities) {
    if (a.excluded) continue
    const date = parseDate(a.date)
    if (!date) continue
    const index = Math.floor(Math.round((startOfDay(date).getTime() - start.getTime()) / DAY_MS) / 7)
    const week = weeks[index]
    if (!week) continue
    week.seconds += a.duration_seconds || 0
    week.meters += a.distance_meters || 0
    week.count += 1
    week.disciplines[discipline(a.sport)] += a.duration_seconds || 0
  }
  return weeks
}

// ── Forms ────────────────────────────────────────────────────────────────────

export type TargetMode = 'time' | 'pace'

export interface GoalForm {
  kind: GoalKind
  name: string
  sport: string
  /** km, or m for swimming; for a multisport race the total of a goal without legs */
  distance: string
  /** The legs of a multisport race, in order; empty for other sports */
  legs: LegInput[]
  targetMode: TargetMode
  /** H:MM:SS, or M:SS per km (per 100 m) in pace mode */
  target: string
  /**
   * The exact target time behind a pace that was converted from it (a pace is rounded to the
   * second); cleared when the target is typed, so switching back and forth loses nothing.
   */
  exactSeconds: number | null
  /** A new best effort that beats a record instead of a time, or null */
  record: GoalRecord | null
  /** The record's target: metres climbed, or km (m for swimming) */
  amount: string
  /** dd-mm-yyyy */
  date: string
  location: string
  priority: GoalPriority
  notes: string
  /** A campaign id, or '' for none */
  campaignId: string
}

/** The form of a goal, or of a new one (in a campaign: of the campaign's sport, `campaignSport`). */
export function goalForm(goal: Goal | null, campaignId: number | null = null, campaignSport: string | null = null): GoalForm {
  const sport = goal?.sport ?? campaignSport ?? 'running'
  const legs = goal && goalLegs(goal)
  return {
    kind: goal?.kind ?? 'race',
    name: goal?.name ?? '',
    sport,
    legs: legs ? legInputs(legs) : emptyLegs(sport),
    distance: distanceInput(goal?.distance_meters ?? null, goal?.sport ?? 'running'),
    targetMode: 'time',
    target: formatTimeInput(goal?.target_seconds),
    exactSeconds: null,
    record: goal?.record ?? null,
    amount: goal?.record && goal.target_amount ? recordInput(goal.record, goal.target_amount, goal.sport) : '',
    date: goal?.date ? formatDate(goal.date) : '',
    location: goal?.location ?? '',
    // A goal set within a campaign joins its A goal
    priority: goal?.priority ?? (campaignId !== null ? 'B' : 'A'),
    notes: goal?.notes ?? '',
    campaignId: String(goal ? (goal.campaign_id ?? '') : (campaignId ?? '')),
  }
}

/** The form with its target shown as a time or a pace, converted when there is a distance. */
export function switchTargetMode(form: GoalForm, mode: TargetMode): GoalForm {
  if (form.targetMode === mode) return form
  const meters = formMeters(form)
  if (!meters || !isValidTime(form.target)) return { ...form, targetMode: mode, target: '', exactSeconds: null }
  if (mode === 'pace') {
    const seconds = parseTimeInput(form.target)!
    return { ...form, targetMode: mode, target: paceFromTime(seconds, meters, form.sport), exactSeconds: seconds }
  }
  const seconds = form.exactSeconds ?? timeFromPace(form.target, meters, form.sport)
  return { ...form, targetMode: mode, target: formatTimeInput(seconds), exactSeconds: null }
}

/** Whether a distance is one of a sport's PR distances. */
export const isPrDistance = (meters: number | null, sport: string) =>
  meters !== null && (PR_DISTANCES[sport] ?? []).some((d) => Math.abs(d - meters) < 0.5)

// ── New best efforts ─────────────────────────────────────────────────────────

/** The fastest effort per best-effort distance of a sport (efforts of the sport's group, as on the Best Efforts page). */
export function bestPerDistance(efforts: BestEffortRow[], sport: string): Map<number, BestEffortRow> {
  const bests = new Map<number, BestEffortRow>()
  for (const d of PR_DISTANCES[sport] ?? []) {
    const best = efforts
      .filter((e) => Math.abs(e.distance_meters - d) < 0.5)
      .reduce<BestEffortRow | null>((b, e) => (!b || e.duration_seconds < b.duration_seconds ? e : b), null)
    if (best) bests.set(d, best)
  }
  return bests
}

/** A target to beat a best effort by. */
export interface BestEffortTarget {
  label: string
  seconds: number
}

/** Targets are rounded to this many seconds: finer for short efforts. */
function targetStep(seconds: number): number {
  if (seconds <= 180) return 1
  if (seconds <= 900) return 5
  if (seconds <= 3600) return 10
  if (seconds <= 3 * 3600) return 30
  return 60
}

/**
 * Targets faster than a best effort of `best` seconds, each a round time: just under it, about
 * 2% faster and about 5% faster.
 */
export function bestEffortTargets(best: number): BestEffortTarget[] {
  const step = targetStep(best)
  // The largest multiple of the step strictly below `x`, and at most one
  const below = (x: number) => Math.ceil(x / step - 1e-9) * step - step
  const atMost = (x: number) => Math.floor(x / step + 1e-9) * step
  const beat = below(best)
  const clear = Math.min(atMost(best * 0.98), beat - step)
  const leap = Math.min(atMost(best * 0.95), clear - step)
  return [
    { label: 'Beat it', seconds: beat },
    { label: 'A clear step', seconds: clear },
    { label: 'A big leap', seconds: leap },
  ].filter((t) => t.seconds > 0)
}

/** The name a new best-effort goal gets when none is given: "5 km in 19:45". */
export const bestEffortName = (meters: number, sport: string, seconds: number) => `${distanceLabel(meters, sport)} in ${formatTimeInput(seconds)}`

// ── Record goals ─────────────────────────────────────────────────────────────

/** A record in metres as shown: "850 m" climbed, "21.1 km" (or "3000 m" swum). */
export function recordAmountText(record: GoalRecord, meters: number, sport: string): string {
  if (record === 'elevation' || isSwimming(sport)) return `${Math.round(meters)} m`
  return `${+(meters / 1000).toFixed(1)} km`
}

/** The unit a record's target is typed in. */
export const recordUnit = (record: GoalRecord, sport: string) => (record === 'elevation' ? 'm' : distanceUnit(sport))

/** A record's target as typed: metres climbed, or a distance in km (m for swimming). */
export function recordInput(record: GoalRecord, meters: number, sport: string): string {
  return record === 'elevation' ? String(Math.round(meters)) : distanceInput(meters, sport)
}

export function parseRecordInput(record: GoalRecord, text: string, sport: string): number | null {
  if (record === 'distance') return parseDistanceInput(text, sport)
  const value = Number(text.trim().replace(',', '.'))
  return text.trim() && Number.isFinite(value) && value > 0 ? value : null
}

/** A target to beat a record with, in metres. */
export interface RecordTarget {
  label: string
  meters: number
}

/** Record targets are rounded to this many metres. */
function recordStep(record: GoalRecord, best: number, sport: string): number {
  if (record === 'elevation') return best < 300 ? 10 : best < 1500 ? 50 : 100
  if (isSwimming(sport)) return best < 2000 ? 100 : 500
  return best < 20000 ? 1000 : best < 100000 ? 5000 : 10000
}

/**
 * Targets beyond a record of `best` metres, each a round amount: just over it, about 10% more
 * and about 25% more (a climb or a distance grows in bigger steps than a time shrinks).
 */
export function recordTargets(record: GoalRecord, best: number, sport: string): RecordTarget[] {
  const step = recordStep(record, best, sport)
  // The smallest multiple of the step strictly above `x`, and at least `x`
  const above = (x: number) => Math.floor(x / step + 1e-9) * step + step
  const atLeast = (x: number) => Math.ceil(x / step - 1e-9) * step
  const beat = above(best)
  const clear = Math.max(atLeast(best * 1.1), beat + step)
  const leap = Math.max(atLeast(best * 1.25), clear + step)
  return [
    { label: 'Beat it', meters: beat },
    { label: 'A clear step', meters: clear },
    { label: 'A big leap', meters: leap },
  ]
}

/** The name a record goal gets when none is given: "Climb 900 m in one go", "25 km in one go". */
export function recordGoalName(record: GoalRecord, meters: number, sport: string): string {
  const amount = recordAmountText(record, meters, sport)
  return record === 'elevation' ? `Climb ${amount} in one go` : `${amount} in one go`
}

/** A goal's target as shown: a time, or a record's climb or distance; null without one. */
export function goalTargetText(goal: Pick<Goal, 'record' | 'target_amount' | 'target_seconds' | 'sport'>): string | null {
  if (goal.record) return goal.target_amount ? recordAmountText(goal.record, goal.target_amount, goal.sport) : null
  return goal.target_seconds ? formatDuration(goal.target_seconds) : null
}

/** A goal's result as shown: the race time or fastest effort, or a record goal's best so far. */
export function goalResultText(goal: Pick<Goal, 'record' | 'result_amount' | 'result_seconds' | 'sport'>): string | null {
  if (goal.record) return goal.result_amount != null ? recordAmountText(goal.record, goal.result_amount, goal.sport) : null
  return goal.result_seconds != null ? formatDuration(goal.result_seconds) : null
}

/** How many metres a record goal's best so far is beyond its target (negative: still to go), or null. */
export function recordMargin(goal: Pick<Goal, 'record' | 'result_amount' | 'target_amount'>): number | null {
  if (!goal.record || goal.result_amount == null || goal.target_amount == null) return null
  return goal.result_amount - goal.target_amount
}

/**
 * A new best effort form for a sport: its pick stays when the sport has it, else it is the
 * sport's 5 km (its second best-effort distance), or the longest activity for a sport without
 * best-effort distances.
 */
export function bestEffortPick(form: GoalForm, sport: string): GoalForm {
  if (form.record) return { ...form, sport, exactSeconds: null }
  const distances = PR_DISTANCES[sport] ?? []
  const current = parseDistanceInput(form.distance, form.sport)
  const distance = distances.find((d) => current !== null && Math.abs(d - current) < 0.5) ?? distances[1] ?? distances[0]
  if (distance === undefined) return { ...form, sport, record: 'distance', exactSeconds: null }
  return { ...form, sport, distance: distanceInput(distance, sport), exactSeconds: null }
}

/** The API body of a goal form, or what is wrong with it. */
export function goalPayload(form: GoalForm): { payload: Record<string, unknown> } | { error: string } {
  const record = form.kind === 'pr' ? form.record : null
  const withLegs = hasLegs(form)
  const legs = withLegs ? parseLegs(form.legs) : null
  if (withLegs && !legs && form.legs.some((l) => l.distance.trim())) return { error: 'Every leg needs a distance' }
  if (legs && legs.length < MIN_LEGS) return { error: 'A multisport race has at least two legs' }
  const distance = record ? null : formMeters(form)
  if (!record && !legs && form.distance.trim() && distance === null) return { error: 'The distance must be a number' }
  if (form.kind === 'pr' && !record && !isPrDistance(distance, form.sport)) {
    return { error: 'Pick the best effort to beat' }
  }
  let date: string | null = null
  if (form.date.trim()) {
    const parsed = parseDateInput(form.date)
    if (!parsed) return { error: 'Use dd-mm-yyyy for the date' }
    date = parsed.slice(0, 10)
  } else {
    return { error: form.kind === 'race' ? 'A race goal needs the race date' : 'A new best effort needs a deadline' }
  }
  let target: number | null = null
  let amount: number | null = null
  if (record) {
    amount = parseRecordInput(record, form.amount, form.sport)
    if (amount === null) return { error: record === 'elevation' ? 'Set how much to climb' : 'Set how far to go' }
  } else if (form.target.trim()) {
    if (!isValidTime(form.target)) return { error: TIME_RULE }
    if (form.targetMode === 'pace') {
      if (!distance) return { error: 'A target pace needs a distance' }
      target = form.exactSeconds ?? timeFromPace(form.target, distance, form.sport)
    } else {
      target = parseTimeInput(form.target)
    }
  }
  if (form.kind === 'pr' && !record && !target) return { error: 'A new best effort needs a target time' }
  // A new best effort is named after itself when left empty
  const name =
    form.name.trim() ||
    (record ? recordGoalName(record, amount!, form.sport) : form.kind === 'pr' ? bestEffortName(distance!, form.sport, target!) : '')
  if (!name) return { error: 'Give the goal a name' }
  return {
    payload: {
      kind: form.kind,
      name,
      sport: form.sport,
      distance_meters: distance,
      legs,
      target_seconds: target,
      record,
      target_amount: amount,
      date,
      location: form.location.trim() || null,
      priority: form.priority,
      notes: form.notes.trim() || null,
      campaign_id: form.campaignId ? Number(form.campaignId) : null,
    },
  }
}

export interface CampaignForm {
  /** Empty: "Road to" its goal */
  name: string
  start: string
  end: string
  notes: string
  /** The goal a new campaign is made for (its A goal); null when editing. */
  goalId: number | null
}

/** Weeks a new campaign runs up to its goal. */
export const DEFAULT_CAMPAIGN_WEEKS = 16

/** A campaign's form; a new one runs the 16 weeks up to the goal it is made for. */
export function campaignForm(campaign: Campaign | null, goal: Goal | null = null, today = new Date()): CampaignForm {
  if (campaign) {
    return {
      name: campaign.name,
      start: formatDate(campaign.start_date),
      end: formatDate(campaign.end_date),
      notes: campaign.notes ?? '',
      goalId: null,
    }
  }
  const goalDay = goal?.date ? parseDate(goal.date) : null
  // Starts on a Monday, so the campaign's weeks run Monday to Sunday
  const start = goalDay ? addDays(mondayOf(goalDay), -(DEFAULT_CAMPAIGN_WEEKS - 1) * 7) : mondayOf(startOfDay(today))
  const end = goalDay ?? addDays(start, DEFAULT_CAMPAIGN_WEEKS * 7 - 1)
  return { name: '', start: formatDate(start), end: formatDate(end), notes: '', goalId: goal?.id ?? null }
}

/** The API body of a campaign form (with `goal_id` for a new one), or what is wrong with it. */
export function campaignPayload(form: CampaignForm): { payload: Record<string, unknown> } | { error: string } {
  const start = parseDateInput(form.start)?.slice(0, 10)
  const end = parseDateInput(form.end)?.slice(0, 10)
  if (!start || !end) return { error: 'Use dd-mm-yyyy for the dates' }
  if (end < start) return { error: 'The campaign cannot end before it starts' }
  return {
    payload: {
      name: form.name.trim() || null,
      start_date: start,
      end_date: end,
      notes: form.notes.trim() || null,
      ...(form.goalId !== null ? { goal_id: form.goalId } : {}),
    },
  }
}

/** Sports that count as one for goals: a trail run is a run (as app/campaigns.py `_FAMILIES`). */
const GOAL_SPORT_FAMILIES = [
  ['running', 'trail_running'],
  ['triathlon', 'duathlon', 'multisport'],
]

/** Whether two goals' sports are the same for a campaign. */
export const sameGoalSport = (a: string, b: string) => a === b || GOAL_SPORT_FAMILIES.some((f) => f.includes(a) && f.includes(b))

/** The sports of a multisport race's legs, which its campaign trains (as app/training/campaigns.py `_LEG_SPORTS`). */
const TUNE_UP_SPORTS = ['swimming', 'cycling', 'running', 'trail_running']

/**
 * Whether a goal of `sport` fits a campaign whose main goal is of `mainSport`: the same sport, or
 * a swim, ride or run on the way to a triathlon or duathlon (not the other way round).
 */
export const fitsCampaign = (sport: string, mainSport: string) =>
  sameGoalSport(sport, mainSport) || (isMultisport(mainSport) && TUNE_UP_SPORTS.includes(sport))

/** The sports a goal in a campaign of `sport` may have. */
export const goalSportsFor = (sport: string, sports: string[]) => sports.filter((s) => fitsCampaign(s, sport))

/**
 * The campaigns a goal may join: only as a B or C goal, only those its sport fits (by their A
 * goal's, when `goals` are known), and only those whose period holds its date (`date` as YYYY-MM-DD; a
 * PR goal without a deadline may join any). A goal already in a campaign keeps it on the list,
 * wherever its date has moved since.
 */
export function joinableCampaigns<C extends Pick<Campaign, 'id' | 'start_date' | 'end_date'> & { goals?: Pick<Goal, 'priority' | 'date' | 'sport'>[] }>(
  goal: { priority: GoalPriority; date: string | null; sport?: string; campaignId?: number | null },
  campaigns: C[],
): C[] {
  if (goal.priority === 'A') return []
  return campaigns.filter((c) => {
    const sport = c.goals ? mainGoal(c.goals)?.sport : undefined
    if (goal.sport && sport && !fitsCampaign(goal.sport, sport)) return false
    return c.id === goal.campaignId || !goal.date || (goal.date >= c.start_date.slice(0, 10) && goal.date <= c.end_date.slice(0, 10))
  })
}

/**
 * The day a campaign builds up to, in words: race day for a race, the deadline for a PR (the
 * campaign's last day without one).
 */
export function goalDayText(goal: Pick<Goal, 'kind' | 'date'> | null): string {
  if (goal?.kind !== 'pr') return 'race day'
  return goal.date ? 'the deadline' : "the campaign's last day"
}

/**
 * The priorities a goal may have, `campaignId` the campaign it is set to join: a campaign's A
 * goal stays A (every campaign has one); a goal joining a campaign is B or C; any other may be
 * any.
 */
export function allowedPriorities(goal: Pick<Goal, 'priority' | 'campaign_id'> | null, campaignId: number | null): GoalPriority[] {
  if (goal?.priority === 'A' && goal.campaign_id !== null) return ['A']
  return campaignId !== null ? ['B', 'C'] : ['A', 'B', 'C']
}

// ── Timeline ─────────────────────────────────────────────────────────────────

export type TimelineRange = 'year' | 'all'

export interface TimelineBar {
  campaign: Campaign
  lane: number
  /** Position and width in % of the timeline. */
  left: number
  width: number
  state: CampaignState
  /** Share of the bar done, 0–1. */
  fraction: number
  /** The main goal's status, which colours a finished campaign. */
  status: GoalStatus | null
}

export interface TimelineMarker {
  goal: Goal
  lane: number
  left: number
}

export interface TimelineTick {
  left: number
  label: string
  /** The first month of a year, labelled with the year. */
  year: boolean
}

export interface TimelineLayout {
  start: Date
  end: Date
  lanes: number
  bars: TimelineBar[]
  markers: TimelineMarker[]
  ticks: TimelineTick[]
  /** Position of today, or null when outside the timeline. */
  today: number | null
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MIN_SPAN_DAYS = 180
const PAD_DAYS = 14

/** The day a goal is shown on: its date, or for a PR goal without one the day it was reached. */
export function goalDay(goal: Goal): Date | null {
  return parseDate(goal.date ?? (goal.kind === 'pr' ? goal.result_date : null))
}

/**
 * Where campaigns (bars) and goals (markers) go on a horizontal timeline. Campaigns that
 * overlap go in separate lanes; goals sit on their campaign's lane, goals without a campaign
 * on a lane of their own at the bottom. ``year`` shows the six months around today, ``all``
 * everything with some room around it.
 */
export function timelineLayout(
  campaigns: Campaign[],
  goals: Goal[],
  today = new Date(),
  range: TimelineRange = 'all',
): TimelineLayout | null {
  const now = startOfDay(today)
  const dated = goals.map((g) => [g, goalDay(g)] as const).filter((pair): pair is [Goal, Date] => pair[1] !== null)
  if (!campaigns.length && !dated.length) return null

  let start: Date
  let end: Date
  if (range === 'year') {
    start = addDays(now, -182)
    end = addDays(now, 183)
  } else {
    const days = [
      now,
      ...campaigns.flatMap((c) => [parseDate(c.start_date), parseDate(c.end_date)]),
      ...dated.map(([, d]) => d),
    ].filter((d): d is Date => d !== null)
    start = addDays(new Date(Math.min(...days.map((d) => d.getTime()))), -PAD_DAYS)
    end = addDays(new Date(Math.max(...days.map((d) => d.getTime()))), PAD_DAYS)
    const short = MIN_SPAN_DAYS - (end.getTime() - start.getTime()) / DAY_MS
    if (short > 0) {
      start = addDays(start, -Math.ceil(short / 2))
      end = addDays(end, Math.ceil(short / 2))
    }
  }
  start = startOfDay(start)
  end = startOfDay(end)
  // In whole days, so a 23- or 25-hour day around daylight saving time does not shift anything
  const dayIndex = (d: Date) => Math.round((startOfDay(d).getTime() - start.getTime()) / DAY_MS)
  const span = dayIndex(end)
  const at = (d: Date) => (dayIndex(d) / span) * 100
  const clip = (x: number) => Math.min(100, Math.max(0, x))

  // Lanes: each campaign in the first lane free since before it starts
  const laneEnds: string[] = []
  const bars: TimelineBar[] = []
  const laneOf = new Map<number, number>()
  for (const campaign of [...campaigns].sort((a, b) => a.start_date.localeCompare(b.start_date))) {
    let lane = laneEnds.findIndex((last) => last < campaign.start_date)
    if (lane < 0) lane = laneEnds.length
    laneEnds[lane] = campaign.end_date
    laneOf.set(campaign.id, lane)
    const first = parseDate(campaign.start_date)!
    // To the end of its last day
    const last = addDays(parseDate(campaign.end_date)!, 1)
    if (last <= start || first >= end) continue
    const left = clip(at(first))
    const period = campaignPeriod(campaign, today)
    bars.push({
      campaign,
      lane,
      left,
      width: clip(at(last)) - left,
      state: period.state,
      fraction: period.fraction,
      status: mainGoal(campaign.goals)?.status ?? null,
    })
  }
  const loose = dated.some(([g]) => g.campaign_id === null || !laneOf.has(g.campaign_id))
  const baseLanes = laneEnds.length + (loose ? 1 : 0)
  // Goals on the same lane and day are stacked: the second one a row below the first, and so
  // on. A lane is as many rows high as its busiest day needs, the extra rows right under it.
  const stack = new Map<string, number>()
  const placed = dated
    .filter(([, d]) => d >= start && d < end)
    .map(([goal, d]) => {
      const lane = goal.campaign_id !== null && laneOf.has(goal.campaign_id) ? laneOf.get(goal.campaign_id)! : laneEnds.length
      const key = `${lane}:${dayIndex(d)}`
      const row = stack.get(key) ?? 0
      stack.set(key, row + 1)
      return { goal, lane, row, d }
    })
  const rowsOf = new Array<number>(baseLanes).fill(1)
  for (const p of placed) rowsOf[p.lane] = Math.max(rowsOf[p.lane], p.row + 1)
  const firstRow: number[] = []
  let lanes = 0
  for (const rows of rowsOf) {
    firstRow.push(lanes)
    lanes += rows
  }
  for (const bar of bars) bar.lane = firstRow[bar.lane]
  const markers: TimelineMarker[] = placed.map(({ goal, lane, row, d }) => ({
    goal,
    lane: firstRow[lane] + row,
    // In the middle of its day
    left: at(d) + 50 / span,
  }))

  // A tick per month, or per quarter when the timeline is long
  const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth()
  const step = months > 30 ? 3 : 1
  const ticks: TimelineTick[] = []
  for (let d = new Date(start.getFullYear(), start.getMonth() + 1, 1); d < end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    if (d.getMonth() % step !== 0) continue
    const year = d.getMonth() === 0
    ticks.push({ left: at(d), label: year ? String(d.getFullYear()) : MONTHS[d.getMonth()], year })
  }

  return { start, end, lanes, bars, markers, ticks, today: now >= start && now < end ? at(now) : null }
}

