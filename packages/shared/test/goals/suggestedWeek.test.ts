import { describe, expect, it } from 'vitest'
import { HARD_SESSIONS, MATCH_SHARE, campaignSuggestedWeek, dashboardCampaign, matchRuns, paceSourceText, suggestedWeek, volumeHistory } from '../../src/goals/suggestedWeek'
import { paceRange, runPace, trainingPaces } from '../../src/goals/profiles/running'
import type { SessionType, SuggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { Campaign, Goal, TrainingActivity } from '../../src/core/types'
import { bestEffort, trainingActivity } from '../factories'

const MARATHON = 42195

// 14 weeks from Monday 5 January: base weeks 1–4, build 5–8, peak 9–11, taper 12–14
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-12' }

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1, kind: 'race', name: 'Rotterdam Marathon', sport: 'running', distance_meters: MARATHON,
    target_seconds: 3 * 3600 + 15 * 60, date: '2026-04-12', location: 'Rotterdam', priority: 'A', notes: null,
    campaign_id: 7, campaign_name: null, activity_id: null, marked_race: false, created_at: '2026-01-01T00:00:00',
    status: 'upcoming', record: null, target_amount: null, result_amount: null, result_seconds: null, result_activity_id: null, result_date: null, ...fields,
  }
}

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12)
const at = (d: Date, fields: Partial<TrainingActivity> = {}) => trainingActivity({ date: `${dayKey(d)}T08:00:00`, ...fields })

/** `perWeek` runs of `meters` every week from `from` up to (not including) `until`. */
function steady(from: Date, until: Date, perWeek = 4, meters = 10000): TrainingActivity[] {
  const runs: TrainingActivity[] = []
  for (let d = from; d < until; d = addDays(d, 7)) {
    for (let i = 0; i < perWeek; i++) runs.push(at(addDays(d, i * 2), { distance_meters: meters }))
  }
  return runs
}

const HISTORY = steady(day(2025, 10, 6), day(2026, 4, 13))
/** Only the runs before a week, so none of them ticks off a session. */
const before = (d: Date) => HISTORY.filter((a) => new Date(a.date) < new Date(d.getFullYear(), d.getMonth(), d.getDate()))

function week(today: Date, activities = before(today), main: Goal | null = goal(), options = {}): SuggestedWeek {
  const result = suggestedWeek(CAMPAIGN, main, activities, { today, ...options })
  if (!result || result.kind !== 'week') throw new Error(`no week: ${JSON.stringify(result)}`)
  return result
}

const types = (w: SuggestedWeek) => w.sessions.map((s) => s.type).sort()

describe('suggestedWeek', () => {
  it('suggests nothing outside the campaign', () => {
    expect(suggestedWeek(CAMPAIGN, goal(), HISTORY, { today: day(2026, 1, 1) })).toBeNull()
    expect(suggestedWeek(CAMPAIGN, goal(), HISTORY, { today: day(2026, 4, 20) })).toBeNull()
  })

  it('suggests sessions towards a running PR as towards a race', () => {
    const pr = week(day(2026, 1, 14), before(day(2026, 1, 14)), goal({ kind: 'pr' }))
    expect(pr.sessions.length).toBeGreaterThan(0)
  })

  it('says what is missing without a running race or PR goal', () => {
    for (const main of [null, goal({ sport: 'cycling' }), goal({ distance_meters: null })]) {
      expect(suggestedWeek(CAMPAIGN, main, HISTORY, { today: day(2026, 1, 14) })).toMatchObject({ kind: 'none' })
    }
  })

  it('builds base weeks from easy running, a little more than lately, with strides', () => {
    const w = week(day(2026, 1, 14))
    expect(w).toMatchObject({ week: 2, phase: 'Base', baselineVolume: 40000 })
    expect(types(w)).toEqual(['easy', 'easy', 'easy', 'long'])
    expect(w.sessions.find((s) => s.type === 'long')!.volume).toBe(13000)
    expect(w.sessions.filter((s) => s.title === 'Easy run with strides')).toHaveLength(1)
    // 7% more than 40 km, rounded per session
    expect(w.plannedVolume).toBeGreaterThanOrEqual(42000)
    expect(w.plannedVolume).toBeLessThanOrEqual(44000)
  })

  it('makes every fourth week lighter', () => {
    const w = week(day(2026, 1, 28))
    expect(w.week).toBe(4)
    expect(w.plannedVolume).toBeLessThan(34000)
    expect(w.notes.join(' ')).toContain('lighter week')
  })

  it('adds a tempo run in build weeks, longer as the phase goes on', () => {
    expect(week(day(2026, 2, 4)).sessions.find((s) => s.type === 'tempo')!.detail).toContain('20 min')
    expect(week(day(2026, 2, 11)).sessions.find((s) => s.type === 'tempo')!.detail).toContain('25 min')
  })

  it('gives a marathon race-pace work in peak weeks', () => {
    const w = week(day(2026, 3, 4))
    expect(w.phase).toBe('Peak')
    expect(types(w)).toEqual(['easy', 'long', 'race_pace', 'tempo'])
    expect(w.sessions.find((s) => s.type === 'long')!.detail).toMatch(/the last [\d.]+ km at 4:3\d/)
    expect(w.notes.join(' ')).toContain('easy day between')
  })

  it('gives a 10 km intervals in peak weeks', () => {
    const tenK = goal({ distance_meters: 10000, target_seconds: 45 * 60 })
    // A 10 km tapers 1 week: peak is weeks 11–13
    const w = week(day(2026, 3, 18), undefined, tenK)
    expect(w.phase).toBe('Peak')
    expect(w.sessions.find((s) => s.type === 'intervals')!.detail).toContain('4 × 1 km')
    expect(w.sessions.find((s) => s.type === 'long')!.detail).not.toContain('the last')
  })

  it('tapers from the volume before the taper', () => {
    const w = week(day(2026, 3, 25))
    expect(w).toMatchObject({ week: 12, phase: 'Taper' })
    expect(w.notes[0]).toContain('85%')
    expect(types(w)).toContain('race_pace')
  })

  it('keeps race week short, with a shakeout and the race', () => {
    const w = week(day(2026, 4, 8))
    expect(w.week).toBe(14)
    expect(types(w)).toEqual(['easy', 'easy', 'race', 'shakeout'])
    const race = w.sessions.find((s) => s.type === 'race')!
    expect(race.title).toBe('Rotterdam Marathon')
    expect(race.detail).toContain('target 3:15:00')
    expect(w.plannedVolume).toBeLessThan(25000)
  })

  it('starts gently without recent running', () => {
    const w = week(day(2026, 1, 14), [])
    expect(w.plannedVolume).toBeGreaterThanOrEqual(15000)
    expect(w.sessions).toHaveLength(3)
    expect(w.notes.join(' ')).toContain('Little running')
  })

  it('follows the usual number of runs a week', () => {
    const six = steady(day(2025, 10, 6), day(2026, 1, 12), 6, 8000)
    expect(week(day(2026, 1, 14), six).sessions).toHaveLength(6)
    const two = steady(day(2025, 10, 6), day(2026, 1, 12), 2, 8000)
    expect(week(day(2026, 1, 14), two).sessions).toHaveLength(3)
  })

  it('takes paces from the target, the prediction or else describes the effort', () => {
    const target = week(day(2026, 3, 4))
    expect(target.paceSource).toBe('target')
    expect(target.sessions.find((s) => s.type === 'race_pace')!.detail).toContain('4:35–4:40 /km')

    const predicted = week(day(2026, 3, 4), undefined, goal({ target_seconds: null }), { predictedSeconds: 3 * 3600 })
    expect(predicted.paceSource).toBe('prediction')

    const none = week(day(2026, 3, 4), undefined, goal({ target_seconds: null }))
    expect(none.paceSource).toBeNull()
    expect(none.sessions.find((s) => s.type === 'race_pace')!.detail).toContain('race effort')
    expect(none.sessions.every((s) => !s.detail.includes('/km'))).toBe(true)
  })

  it('swaps the hard sessions for recovery runs when overreaching', () => {
    const today = day(2026, 2, 4)
    const crash = Array.from({ length: 10 }, (_, i) => at(addDays(today, -10 + i), { load: 250, distance_meters: 15000 }))
    const w = week(today, [...before(today), ...crash])
    expect(types(w)).toContain('recovery')
    expect(types(w)).not.toContain('tempo')
    expect(w.notes.join(' ')).toContain('overreaching')
  })

  it('ticks off sessions with this week’s runs and leaves out excluded ones', () => {
    const today = day(2026, 2, 6)
    const tempo = at(day(2026, 2, 3), { intensity: 'tempo', name: 'Tempo Tuesday', distance_meters: 9000, moving_seconds: 2520 })
    const long = at(day(2026, 2, 5), { kind: 'training', name: 'Long one', distance_meters: 14000 })
    const gone = at(day(2026, 2, 6), { intensity: 'easy', distance_meters: 6000 })
    const w = week(today, [...before(new Date(2026, 1, 2)), tempo, long, gone], goal(), { excludedIds: new Set([gone.id]) })
    expect(w.sessions.find((s) => s.type === 'tempo')!.done?.name).toBe('Tempo Tuesday')
    expect(w.sessions.find((s) => s.type === 'long')!.done?.name).toBe('Long one')
    expect(w.sessions.filter((s) => s.done)).toHaveLength(2)
    expect(w.doneVolume).toBe(23000)
  })
})

describe('matchRuns', () => {
  // Easy pace from 5:10 /km: hard sessions want a faster average
  const session = (type: SessionType, meters: number) => ({
    type,
    volume: meters,
    minVolume: meters * MATCH_SHARE[type],
    maxPace: HARD_SESSIONS.has(type) ? 310 : null,
  })
  const sessions = [session('long', 20000), session('race_pace', 9000), session('easy', 8000)]
  const fast = { avg_speed_ms: 1000 / 280 }
  it('matches by intensity first, then by distance, and keeps the rest as extra', () => {
    const runs = [
      at(day(2026, 2, 2), { intensity: 'easy', distance_meters: 8000 }),
      at(day(2026, 2, 3), { intensity: 'tempo', distance_meters: 10000, ...fast }),
      at(day(2026, 2, 4), { distance_meters: 7000 }),
      at(day(2026, 2, 5), { distance_meters: 6000 }),
    ]
    const { done, extra } = matchRuns(sessions, runs)
    expect(done.map((d) => d?.id)).toEqual([undefined, runs[1].id, runs[0].id])
    expect(extra.map((e) => e.id)).toEqual([runs[2].id, runs[3].id])
  })
  it('needs 80% of the long run', () => {
    expect(matchRuns(sessions, [at(day(2026, 2, 7), { distance_meters: 16000 })]).done[0]).not.toBeNull()
    const short = matchRuns(sessions, [at(day(2026, 2, 7), { distance_meters: 15000 })])
    expect(short.done[0]).toBeNull()
    // Still long enough for the easy run
    expect(short.done[2]).not.toBeNull()
  })
  it('needs 70% of an easy run', () => {
    expect(matchRuns(sessions, [at(day(2026, 2, 7), { distance_meters: 5500 })]).extra).toHaveLength(1)
    expect(matchRuns(sessions, [at(day(2026, 2, 7), { distance_meters: 5600 })]).done[2]).not.toBeNull()
  })
  it('does not count a short hard run, a trail race or a tempo run, for a longer hard session', () => {
    for (const fields of [{ kind: 'race', sport: 'trail_running' }, { intensity: 'tempo' }]) {
      const { done, extra } = matchRuns(sessions, [at(day(2026, 2, 7), { distance_meters: 5000, ...fast, ...fields })])
      expect(done.every((d) => d === null)).toBe(true)
      expect(extra).toHaveLength(1)
    }
  })
  it('needs a hard session faster than easy pace, grade-adjusted when known', () => {
    const slow = at(day(2026, 2, 7), { intensity: 'tempo', distance_meters: 9000, avg_speed_ms: 1000 / 340 })
    expect(matchRuns(sessions, [slow]).done[1]).toBeNull()
    const hilly = { ...slow, grade_adjusted_speed: 1000 / 300 }
    expect(matchRuns(sessions, [hilly]).done[1]).not.toBeNull()
  })
  it('counts an easy race as an easy run', () => {
    const { done } = matchRuns(sessions, [at(day(2026, 2, 7), { kind: 'race', intensity: 'easy', distance_meters: 8000 })])
    expect(done[2]).not.toBeNull()
  })
})

describe('runPace', () => {
  it('prefers grade-adjusted speed, then the average, then distance over moving time', () => {
    expect(runPace({ distance_meters: 10000, moving_seconds: 3000, avg_speed_ms: 4, grade_adjusted_speed: 5 })).toBe(200)
    expect(runPace({ distance_meters: 10000, moving_seconds: 3000, avg_speed_ms: 4, grade_adjusted_speed: null })).toBe(250)
    expect(runPace({ distance_meters: 10000, moving_seconds: 3000, avg_speed_ms: null, grade_adjusted_speed: null })).toBe(300)
    expect(runPace({ distance_meters: null, moving_seconds: 0, avg_speed_ms: null, grade_adjusted_speed: null })).toBeNull()
  })
})

describe('paces', () => {
  it('derives training paces from the race pace', () => {
    const p = trainingPaces(277, MARATHON)
    expect(p.easy[0]).toBeGreaterThan(p.race[1])
    expect(p.threshold[1]).toBeLessThan(p.race[0])
    expect(p.interval[1]).toBeLessThan(p.threshold[0])
    expect(p.recovery[0]).toBeGreaterThanOrEqual(p.easy[1])
  })
  it('shows a range, or one pace when both ends round the same', () => {
    expect(paceRange(260, 270)).toBe('4:20–4:30 /km')
    expect(paceRange(270.2, 269.9)).toBe('4:30 /km')
  })
})

describe('paceSourceText', () => {
  it('names the target, the prediction or asks for a target', () => {
    expect(paceSourceText('target', goal())).toBe('Paces from your target of 3h 15m 00s for Rotterdam Marathon.')
    expect(paceSourceText('prediction', goal())).toContain('predicted')
    expect(paceSourceText(null, goal())).toContain('Add a target')
  })
})

describe('volumeHistory', () => {
  it('counts running distance and days per week before the start', () => {
    const runs = [
      at(day(2026, 1, 5), { distance_meters: 5000 }),
      at(day(2026, 1, 5), { distance_meters: 3000 }),
      at(day(2026, 1, 11), { distance_meters: 10000 }),
      at(day(2026, 1, 12), { distance_meters: 99000 }),
      at(day(2026, 1, 6), { sport: 'cycling', distance_meters: 40000 }),
    ]
    expect(volumeHistory(runs, new Date(2026, 0, 12)).at(-1)).toEqual({ volume: 18000, days: 2 })
  })
})

function campaign(id: number, fields: Partial<Campaign> = {}): Campaign {
  return {
    id, name: `Campaign ${id}`, ...CAMPAIGN, notes: null, scheme: null, created_at: '', updated_at: '', goals: [goal({ campaign_id: id })],
    activity_count: 0, distance_meters: 0, duration_seconds: 0, elevation_gain_meters: 0, ...fields,
  }
}

describe('campaignSuggestedWeek', () => {
  const today = day(2026, 3, 4)
  it('leads with the main goal', () => {
    const b = goal({ id: 2, priority: 'B', name: 'Tune-up 10 km', distance_meters: 10000, date: '2026-03-01' })
    const w = campaignSuggestedWeek(campaign(7, { goals: [b, goal()] }), before(today), null, new Set(), today)
    expect(w).toMatchObject({ kind: 'week', phase: 'Peak', paceSource: 'target' })
  })
  it('takes the paces from the predicted finish time without a target', () => {
    const efforts = [bestEffort({ date: '2026-02-20T09:00:00', sport: 'running', distance_meters: 21097.5, duration_seconds: 5400 })]
    const c = campaign(7, { goals: [goal({ target_seconds: null })] })
    expect(campaignSuggestedWeek(c, before(today), efforts, new Set(), today)).toMatchObject({ paceSource: 'prediction' })
    expect(campaignSuggestedWeek(c, before(today), null, new Set(), today)).toMatchObject({ paceSource: null })
  })
})

describe('dashboardCampaign', () => {
  const today = day(2026, 3, 4)
  const finished = campaign(1, { start_date: '2025-06-01', end_date: '2025-10-01' })
  const cycling = campaign(2, { goals: [goal({ sport: 'cycling', campaign_id: 2 })] })
  const a = campaign(3)
  const b = campaign(4)
  it('picks a running campaign whose main goal is a running race', () => {
    expect(dashboardCampaign([finished, cycling, a, b], null, today)?.id).toBe(3)
  })
  it('prefers the next goal’s campaign', () => {
    expect(dashboardCampaign([finished, a, b], goal({ campaign_id: 4 }), today)?.id).toBe(4)
  })
  it('is null without one', () => {
    expect(dashboardCampaign([finished, cycling], null, today)).toBeNull()
  })
})
