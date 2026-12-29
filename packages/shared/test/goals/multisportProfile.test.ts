import { describe, expect, it } from 'vitest'
import { schemeText, suggestCampaignLength, suggestSchemes } from '../../src/goals/campaignSchemes'
import { campaignPhases, raceSeconds } from '../../src/goals/campaignTools'
import { LEG_PRESETS } from '../../src/goals/goals'
import { canSuggest, profileFor } from '../../src/goals/profiles'
import { raceShares, recentTenK, shareSessions, shareWeek, SPORT_RISE } from '../../src/goals/profiles/multisport'
import { effortsPath, needsEfforts, sportProgress, suggestedWeek, volumeHistory, weekPaceText } from '../../src/goals/suggestedWeek'
import type { SuggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { BestEffortRow, CampaignScheme, Goal, GoalLeg, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const MINUTE = 60
const HOUR = 3600
const day = (s: string) => new Date(`${s}T00:00:00`)
const LEGS: GoalLeg[] = [
  { sport: 'swimming', distance_meters: 1500 },
  { sport: 'cycling', distance_meters: 40000 },
  { sport: 'running', distance_meters: 10000 },
]
const goal = (fields: Partial<Goal> = {}) =>
  ({ id: 1, campaign_id: 1, kind: 'race', name: 'City Triathlon', sport: 'triathlon', distance_meters: 51500, legs: LEGS, target_seconds: null, date: '2026-04-26', priority: 'A', ...fields }) as Goal
/** 16 weeks from Monday 5 January, race on the last day: 5 base, 5 build, 3 peak and 3 taper weeks. */
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }

const act = (sport: string, at: string, minutes: number, fields: Partial<TrainingActivity> = {}) =>
  trainingActivity({ name: sport, sport, date: at.includes('T') ? at : `${at}T08:00:00`, moving_seconds: minutes * MINUTE, duration_seconds: minutes * MINUTE, load: 30, ...fields })

/** Two swims, two rides and three runs a week in the 12 weeks before `until`: 45, 120 and 135 minutes by default. */
function triathlete(until: Date, [swim, bike, run] = [45, 120, 135]): TrainingActivity[] {
  const plan: Record<number, [string, number]> = { 0: ['swimming', swim / 2], 1: ['running', run / 3], 2: ['cycling', bike / 2], 3: ['running', run / 3], 4: ['swimming', swim / 2], 5: ['cycling', bike / 2], 6: ['running', run / 3] }
  return Array.from({ length: 84 }, (_, i) => i).flatMap((i) => {
    const [sport, minutes] = plan[i % 7]
    return minutes ? [act(sport, dayKey(addDays(until, i - 84)), minutes)] : []
  })
}

const effort = (sport: string, distance: number, seconds: number, date = '2025-12-20T08:00:00') =>
  ({ sport, distance_meters: distance, duration_seconds: seconds, date }) as BestEffortRow

const week = (today: string, main = goal(), options: Parameters<typeof suggestedWeek>[3] = {}, activities = triathlete(day(today))) => {
  const w = suggestedWeek(CAMPAIGN, main, activities, { today: day(today), maxHr: 190, ...options })
  expect(w?.kind).toBe('week')
  return w as SuggestedWeek
}
const scheme = (fields: Partial<CampaignScheme> = {}): CampaignScheme => ({ key: 'balanced', runs_per_week: 7, peak_weekly_seconds: 8 * HOUR, ramp: 0.08, hard_build: 2, hard_peak: 3, ...fields })
const types = (w: SuggestedWeek, sport: string) => w.sessions.filter((s) => s.sport === sport).map((s) => s.type)

describe('the multisport profile', () => {
  it('needs legs that are all swims, rides or runs', () => {
    expect(canSuggest(goal())).toBe(true)
    // Only a total: known when it is that of a common race
    expect(canSuggest(goal({ legs: null }))).toBe(true)
    expect(canSuggest(goal({ legs: null, distance_meters: 38000 }))).toBe(false)
    const adventure = [...LEGS, { sport: 'other', distance_meters: 4000 }]
    expect(canSuggest(goal({ sport: 'multisport', legs: adventure }))).toBe(false)
    const none = (fields: Partial<Goal>) => suggestedWeek(CAMPAIGN, goal(fields), [], { today: day('2026-01-07') })
    expect(none({ sport: 'multisport', legs: adventure })).toMatchObject({ kind: 'none', reason: expect.stringMatching(/another kind of leg/) })
    expect(none({ legs: null, distance_meters: 38000 })).toMatchObject({ kind: 'none', reason: expect.stringMatching(/distance of each leg/) })
  })

  it('counts the time of its own sports only', () => {
    const duathlon = profileFor(goal({ sport: 'duathlon', legs: LEG_PRESETS.duathlon[0][1] }))!
    expect([...duathlon.sports].sort()).toEqual(['cycling', 'running', 'trail_running'])
    expect(profileFor(goal())!.sports.has('swimming')).toBe(true)
  })

  it('counts two sports on a day as two sessions, and a whole race as one', () => {
    const date = '2026-01-02'
    const history = volumeHistory(
      [
        act('swimming', `${date}T07:00:00`, 30),
        act('running', `${date}T18:00:00`, 30),
        act('cycling', '2026-01-03', 10), // a hop on the bike
        act('triathlon', '2026-01-04', 100, { id: 900 }),
        ...['swimming', 'cycling', 'running'].map((s, i) => act(s, `2026-01-04T1${i}:00:00`, 10, { parent_id: 900 })),
      ],
      day('2026-01-05'),
      profileFor(goal())!,
    )
    expect(history[3]).toEqual({ volume: 100 * MINUTE, days: 3 })
  })

  it('times a race by its legs, and tapers and builds by that', () => {
    // 30 min in the water, 96 on the bike, 60 on foot and two transitions
    expect(raceSeconds(goal())! / MINUTE).toBeCloseTo(191)
    expect(raceSeconds(goal({ target_seconds: 9000 }))).toBe(9000)
    expect(campaignPhases(CAMPAIGN, goal()).map((p) => p.lastWeek)).toEqual([5, 10, 13, 16])
    const lengths = LEG_PRESETS.triathlon.map(([, legs]) => {
      const main = goal({ legs, distance_meters: legs.reduce((s, l) => s + l.distance_meters, 0) })
      return profileFor(main)!.usualCampaignWeeks(main.distance_meters!, raceSeconds(main)!).usual
    })
    expect(lengths).toEqual([10, 12, 16, 24])
  })

  it('always takes efforts, of every sport', () => {
    expect(needsEfforts(goal({ target_seconds: 9000 }))).toBe(true)
    expect(effortsPath(goal())).toBe('/best-efforts')
    expect(effortsPath({ sport: 'swimming' })).toBe('/best-efforts?sport=swimming')
  })
})

describe('sharing a week', () => {
  const race = raceShares(LEGS)

  it('aims for the shares of the race, with enough swimming', () => {
    expect(race.cycling).toBeGreaterThan(race.running)
    expect(race.swimming + race.cycling + race.running).toBeCloseTo(1)
    expect(raceShares([{ ...LEGS[0], distance_meters: 400 }, LEGS[1], LEGS[2]]).swimming).toBeCloseTo(0.18)
    expect(raceShares(LEG_PRESETS.duathlon[0][1]).swimming).toBe(0)
  })

  it('moves there a step at a time', () => {
    const lately = { swimming: 1 * HOUR, cycling: 1 * HOUR, running: 3 * HOUR }
    const { seconds } = shareWeek(5 * HOUR, lately, race)
    expect(seconds.cycling).toBeGreaterThan(lately.cycling)
    expect(seconds.cycling).toBeLessThan(5 * HOUR * race.cycling)
    expect(seconds.running).toBeLessThan(lately.running)
    expect(seconds.swimming + seconds.cycling + seconds.running).toBeCloseTo(5 * HOUR)
  })

  it('never lets hours on the bike hide a jump in running', () => {
    // A cyclist: the race asks for a third running, the legs get 15% more than they are used to
    const lately = { swimming: 1 * HOUR, cycling: 7 * HOUR, running: 1.2 * HOUR }
    const { seconds, held } = shareWeek(10 * HOUR, lately, race)
    expect(seconds.running).toBeCloseTo(1.2 * HOUR * SPORT_RISE.running)
    expect(held).toContain('running')
    expect(seconds.cycling).toBeLessThanOrEqual(7 * HOUR * SPORT_RISE.cycling)
  })

  it('stays below the target when no sport may take more, and fits a light week', () => {
    const none = { swimming: 0, cycling: 0, running: 0 }
    expect(shareWeek(9 * HOUR, none, race).seconds).toEqual({ swimming: HOUR, cycling: 2 * HOUR, running: HOUR })
    const { seconds } = shareWeek(HOUR, none, race)
    expect(seconds.swimming + seconds.cycling + seconds.running).toBeCloseTo(HOUR)
    expect(Math.min(...Object.values(seconds))).toBeGreaterThan(10 * MINUTE)
  })

  it('gives every sport a session, and the others where they are long', () => {
    const caps = { swimming: HOUR, cycling: 2.5 * HOUR, running: 1.5 * HOUR }
    expect(shareSessions(3, { swimming: 1800, cycling: 7200, running: 3600 }, caps)).toEqual({ swimming: 1, cycling: 1, running: 1 })
    // No sessions too short to go out for
    expect(shareSessions(9, { swimming: 1800, cycling: 4000, running: 3600 }, caps)).toEqual({ swimming: 1, cycling: 1, running: 2 })
    expect(shareSessions(3, { swimming: 0, cycling: 5 * HOUR, running: 3600 }, caps)).toEqual({ swimming: 0, cycling: 2, running: 1 })
  })
})

describe('a suggested multisport week', () => {
  it('starts easy, with drills and strides, a little over the last weeks', () => {
    const w = week('2026-01-07', goal(), {}, triathlete(day('2026-01-05')))
    expect(w.phase).toBe('Base')
    expect(w.baselineVolume).toBeCloseTo(5 * HOUR)
    expect(Math.abs(w.plannedVolume - 5.4 * HOUR)).toBeLessThan(20 * MINUTE)
    expect(w.sessions.every((s) => s.type === 'easy' || s.type === 'long')).toBe(true)
    expect(w.sessions.map((s) => s.title)).toEqual(expect.arrayContaining(['Technique swim', 'Long ride', 'Long run', 'Easy run with strides']))
    expect(w.bySport!.map((s) => s.sport)).toEqual(['swimming', 'cycling', 'running'])
    expect(sportProgress(w, profileFor(goal())!)[0]).toEqual({ sport: 'swimming', text: expect.stringMatching(/^Swim 0 min of /) })
    expect(w.bySport!.reduce((sum, s) => sum + s.planned, 0)).toBe(w.plannedVolume)
  })

  it('has a brick every other build week and takes turns in going hard', () => {
    const first = week('2026-02-10', goal(), { scheme: scheme() })
    const second = week('2026-02-17', goal(), { scheme: scheme() })
    expect([first.phase, second.phase]).toEqual(['Build', 'Build'])
    expect([first, second].map((w) => w.sessions.some((s) => s.type === 'brick'))).toEqual([true, false])
    // Two hard sessions each: ride and swim, then run and swim
    expect([types(first, 'cycling'), types(first, 'running')].map((x) => x.includes('tempo'))).toEqual([true, false])
    expect([types(second, 'cycling'), types(second, 'running')].map((x) => x.includes('tempo'))).toEqual([false, true])
    for (const w of [first, second]) expect(types(w, 'swimming')).toContain('tempo')
    const brick = first.sessions.find((s) => s.type === 'brick')!
    expect(brick.parts!.map((p) => p.sport)).toEqual(['cycling', 'running'])
    expect(brick.parts!.reduce((s, p) => s + p.volume, 0)).toBe(brick.volume)
  })

  it('peaks with a brick at race effort every week, never more hard sessions than the scheme', () => {
    for (const today of ['2026-03-17', '2026-03-24', '2026-03-31']) {
      const w = week(today, goal(), { scheme: scheme() })
      expect(w.phase).toBe('Peak')
      const hard = w.sessions.filter((s) => ['tempo', 'intervals', 'race_pace', 'brick'].includes(s.type))
      expect(hard.length).toBe(3)
      expect(hard.filter((s) => s.type === 'brick')[0].title).toBe('Race-effort brick')
      // The run off the bike at race effort is at most half the leg
      expect(hard.find((s) => s.parts)!.parts![1].volume).toBeLessThanOrEqual(30 * MINUTE)
    }
  })

  it('holds the race and one easy session a sport in race week', () => {
    const w = week('2026-04-22', goal({ target_seconds: 9900 }))
    expect(w.sessions[w.sessions.length - 1]).toMatchObject({ type: 'race', detail: 'Swim 1500 m, bike 40 km, run 10 km, target 2:45:00' })
    expect(w.sessions.filter((s) => s.type !== 'race').every((s) => s.type === 'easy' || s.type === 'shakeout')).toBe(true)
    // The race itself is not planned training
    expect(w.plannedVolume).toBeLessThan(3 * HOUR)
  })

  it('makes a brick and hard sessions easy ones when overreaching', () => {
    const tired = triathlete(day('2026-03-17')).map((a) => (a.date > '2026-03-12' ? { ...a, load: 400 } : a))
    const w = week('2026-03-17', goal(), { scheme: scheme() }, tired)
    expect(w.sessions.every((s) => ['easy', 'long', 'recovery'].includes(s.type))).toBe(true)
    expect(w.notes.join(' ')).toMatch(/overreaching/)
  })

  it('leaves the water out of a duathlon, and bricks out of a race without a run after the ride', () => {
    const duathlon = goal({ sport: 'duathlon', legs: LEG_PRESETS.duathlon[1][1], distance_meters: 55000 })
    const w = week('2026-03-17', duathlon, { scheme: scheme() }, triathlete(day('2026-03-17'), [0, 150, 150]))
    expect(w.sessions.some((s) => s.sport === 'swimming')).toBe(false)
    expect(`${w.notes.join(' ')} ${w.paceText}`).not.toMatch(/swim/i)
    expect(w.sessions.some((s) => s.type === 'brick')).toBe(true)
    const runBike = goal({ sport: 'multisport', legs: [LEGS[2], LEGS[1]], distance_meters: 50000 })
    expect(week('2026-03-17', runBike, {}, triathlete(day('2026-03-17'), [0, 150, 150])).sessions.some((s) => s.type === 'brick')).toBe(false)
  })

  it('still suggests something without any training, in every phase', () => {
    for (let i = 0; i < 16; i++) {
      const w = week(dayKey(addDays(day('2026-01-06'), 7 * i)), goal(), {}, [])
      expect(w.sessions.length).toBeGreaterThanOrEqual(3)
      expect(w.sessions.every((s) => s.volume >= 10 * MINUTE && Number.isFinite(s.volume))).toBe(true)
    }
  })

  it('takes paces per sport from efforts, whatever the target', () => {
    const efforts = [effort('swimming', 200, 200), effort('swimming', 400, 420), effort('running', 5000, 1500)]
    const w = week('2026-02-10', goal({ target_seconds: 9900 }), { efforts: efforts.map((e) => ({ ...e, date: '2026-01-20T08:00:00' })) })
    const text = w.sessions.map((s) => s.detail).join(' ')
    expect(text).toMatch(/\/100m/)
    expect(text).toMatch(/bpm/)
    expect(text).toMatch(/\/km/)
    expect(weekPaceText(w, goal())).toMatch(/Swim paces.*Heart rates.*Run paces/)
    const plain = week('2026-02-10', goal(), { maxHr: null })
    expect(plain.sessions.map((s) => s.detail).join(' ')).not.toMatch(/\/km|\/100m|bpm/)
    expect(weekPaceText(plain, goal())).toMatch(/fast 200 m and 400 m.*heart-rate monitor.*fast 5 km/)
  })

  it('reads running form from the best recent effort', () => {
    const today = day('2026-01-10')
    expect(recentTenK([effort('running', 10000, 3000), effort('running', 5000, 1380), effort('cycling', 10000, 900)], today)).toBeCloseTo(1380 * 2 ** 1.06)
    expect(recentTenK([effort('running', 10000, 2400, '2025-08-01T08:00:00'), effort('running', 1000, 200)], today)).toBeNull()
  })
})

describe('ticking off a multisport week', () => {
  const before = triathlete(day('2026-02-09'))
  const build = (done: TrainingActivity[]) => week('2026-02-13', goal(), { scheme: scheme() }, [...before, ...done])
  const brickOf = (w: SuggestedWeek) => w.sessions.find((s) => s.type === 'brick')!

  it('only does sessions of its own sport', () => {
    const w = build([act('running', '2026-02-09', 300)])
    expect(w.sessions.filter((s) => s.done).map((s) => s.sport)).toEqual(['running'])
  })

  it('sees a brick in a run soon after a ride', () => {
    const ride = act('cycling', '2026-02-10T09:00:00', 100)
    const w = build([ride, act('running', '2026-02-10T10:50:00', 25)])
    expect(brickOf(w).done).toMatchObject({ id: ride.id, name: 'cycling + running', volume: 125 * MINUTE })
    expect(w.sessions.filter((s) => s.done)).toHaveLength(1)
    expect(w.extra).toEqual([])
    // Hours apart it is no brick: the run does its own session, the ride was not one of the plan's
    const apart = build([act('cycling', '2026-02-10T09:00:00', 100), act('running', '2026-02-10T15:00:00', 60)])
    expect(brickOf(apart).done).toBeNull()
    expect(apart.sessions.filter((s) => s.done).map((s) => s.sport)).toEqual(['running'])
    expect(apart.extra.map((a) => a.name)).toEqual(['cycling'])
  })

  const race = (date: string, minutes = [30, 80, 50]) => [
    act('triathlon', `${date}T10:00:00`, 165, { id: 700, name: 'The Race' }),
    act('swimming', `${date}T10:00:00`, minutes[0], { parent_id: 700 }),
    act('cycling', `${date}T10:32:00`, minutes[1], { parent_id: 700 }),
    act('running', `${date}T11:55:00`, minutes[2], { parent_id: 700 }),
  ]

  it('takes a multisport activity for a brick, as one', () => {
    const w = build(race('2026-02-12'))
    expect(brickOf(w).done).toMatchObject({ id: 700, name: 'The Race' })
    expect(w.sessions.filter((s) => s.done)).toHaveLength(1)
    // Taken out of the campaign, it does nothing
    const out = week('2026-02-13', goal(), { scheme: scheme(), excludedIds: new Set([700]) }, [...before, ...race('2026-02-12')])
    expect(out.sessions.some((s) => s.done)).toBe(false)
  })

  it('ticks off the race by its legs', () => {
    const w = week('2026-04-26', goal(), {}, [...triathlete(day('2026-04-20')), ...race('2026-04-26')])
    expect(w.sessions[w.sessions.length - 1].done).toMatchObject({ id: 700, name: 'The Race' })
  })

  it('tells a hard ride by heart rate, and takes any swim long enough for a set', () => {
    const zones = (hard: number) => ({ zone_seconds: [0, 0, 1200, hard, 0] })
    const doneTypes = (a: TrainingActivity) => build([a]).sessions.filter((s) => s.done).map((s) => s.type)
    expect(doneTypes(act('cycling', '2026-02-10', 60, zones(1500)))).toEqual(['tempo'])
    expect(doneTypes(act('cycling', '2026-02-10', 60, zones(60)))).not.toContain('tempo')
    expect(doneTypes(act('swimming', '2026-02-10', 40))).toEqual(['tempo'])
  })
})

describe('multisport schemes and lengths', () => {
  const today = day('2026-01-05')
  const activities = triathlete(today)

  it('plays out three build-ups in hours', () => {
    const s = suggestSchemes({ ...CAMPAIGN, goals: [goal()] }, goal(), activities, { today })!
    expect(s.schemes.map((x) => x.scheme.key)).toEqual(['just_enough', 'balanced', 'with_margin'])
    expect(s.searched).toBe(false)
    for (const x of s.schemes) {
      expect(x.scheme.peak_weekly_seconds).toBeGreaterThan(5 * HOUR)
      expect(x.scheme.peak_weekly_meters).toBeUndefined()
      expect(x.risk.loadRatio).toBeLessThanOrEqual(1.5)
      expect(x.projection).toBeNull()
    }
    const [steady, committed, ambitious] = s.schemes.map((x) => x.totalVolume)
    expect(steady).toBeLessThan(committed)
    expect(committed).toBeLessThan(ambitious)
    expect(schemeText(s.schemes[1].scheme, profileFor(goal())!)).toMatch(/sessions a week, up to .* h/)
  })

  it('suggests a length from the race', () => {
    const s = suggestCampaignLength(goal({ date: '2026-07-26' }), activities, { today })!
    expect(s.tailored).toBe(true)
    expect(s.suggested.weeks).toBeGreaterThanOrEqual(12)
    expect(dayKey(s.suggested.end)).toBe('2026-07-26')
  })
})
