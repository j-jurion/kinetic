import { describe, expect, it } from 'vitest'
import {
  bestEffortPick,
  bestEffortTargets,
  bestPerDistance,
  goalDayText,
  allowedPriorities,
  joinableCampaigns,
  goalSportsFor,
  campaignForm,
  campaignPayload,
  campaignPeriod,
  campaignStateText,
  campaignWeeks,
  countdownText,
  daysUntil,
  goalForm,
  LEG_PRESETS,
  addLeg,
  changeLeg,
  goalPayload,
  legNames,
  legsPicked,
  legsTotalText,
  pickLegs,
  pickSport,
  removeLeg,
  goalResultText,
  goalTargetText,
  recordMargin,
  recordTargets,
  goalSummary,
  goalsLoadError,
  mainGoal,
  nextGoals,
  paceFromTime,
  roadToName,
  signedDuration,
  switchTargetMode,
  targetMargin,
  targetPace,
  timeFromPace,
  timelineLayout,
} from '../../src/goals/goals'
import type { GoalForm } from '../../src/goals/goals'
import type { BestEffortRow, Campaign, Goal } from '../../src/core/types'
import { formatDuration } from '../../src/format/format'
import { at } from '../factories'

let nextId = 1

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: nextId++,
    kind: 'race',
    name: 'Rotterdam Marathon',
    sport: 'running',
    distance_meters: 42195,
    target_seconds: 3 * 3600 + 15 * 60,
    date: '2026-04-12',
    location: null,
    priority: 'A',
    notes: null,
    campaign_id: null,
    campaign_name: null,
    activity_id: null,
    marked_race: false,
    created_at: '2026-01-01T00:00:00',
    status: 'upcoming',
    record: null,
    target_amount: null,
    result_amount: null,
    result_seconds: null,
    result_activity_id: null,
    result_date: null,
    ...fields,
  }
}

function campaign(fields: Partial<Campaign> = {}): Campaign {
  return {
    id: nextId++,
    name: 'Road to Rotterdam',
    start_date: '2026-01-05',
    end_date: '2026-04-12',
    notes: null,
    scheme: null,
    created_at: '2026-01-01T00:00:00',
    updated_at: '2026-01-01T00:00:00',
    goals: [],
    activity_count: 0,
    distance_meters: 0,
    duration_seconds: 0,
    elevation_gain_meters: 0,
    ...fields,
  }
}

const form = (fields: Partial<GoalForm> = {}): GoalForm => ({ ...goalForm(null), name: 'Rotterdam', date: '12-04-2026', ...fields })

describe('goal labels', () => {
  it('names a campaign after its main goal', () => {
    expect(roadToName(goal())).toBe('Road to Rotterdam Marathon')
    const b = goal({ priority: 'B', date: '2026-03-01' })
    const a = goal({ priority: 'A', date: '2026-04-12' })
    const later = goal({ priority: 'A', date: '2026-09-01' })
    expect(mainGoal([b, later, a])).toBe(a)
    expect(mainGoal([])).toBeNull()
  })

  it('sums a goal up in one line', () => {
    expect(goalSummary(goal({ location: 'Rotterdam' }))).toBe('Marathon · 12-04-2026 · Rotterdam')
    expect(goalSummary(goal({ kind: 'pr', distance_meters: 5000, date: null }))).toBe('5 km')
    expect(goalSummary(goal({ kind: 'pr', distance_meters: 5000, date: '2026-06-30' }))).toBe('5 km · by 30-06-2026')
  })

  it('gives the target pace and the margin of the result', () => {
    expect(targetPace(goal())).toBe('4:37 /km')
    expect(targetPace(goal({ target_seconds: null }))).toBeNull()
    expect(targetPace(goal({ sport: 'swimming', distance_meters: 1500, target_seconds: 1500 }))).toBe('1:40 /100m')
    expect(targetMargin(goal({ result_seconds: 11500 }))).toBe(-200)
    expect(targetMargin(goal())).toBeNull()
    expect(signedDuration(-200)).toBe('−3:20')
    expect(signedDuration(151)).toBe('+2:31')
    expect(signedDuration(0)).toBe('±0:00')
  })
})

describe('load errors', () => {
  it('explains a server without goals', () => {
    expect(goalsLoadError({ status: 404, message: 'Not Found' })).toMatch(/older version/)
    expect(goalsLoadError({ status: 500, message: 'Request failed (500)' })).toBe('Goals could not be loaded: Request failed (500).')
    expect(goalsLoadError(new TypeError('Failed to fetch'))).toBe('Goals could not be loaded: Failed to fetch.')
  })
})

describe('countdowns', () => {
  it('counts calendar days', () => {
    expect(daysUntil('2026-04-12', at(2026, 4, 11, 23))).toBe(1)
    expect(daysUntil('2026-04-12', at(2026, 4, 12, 9))).toBe(0)
    // Across the change to summer time
    expect(daysUntil('2026-04-12', at(2026, 3, 1))).toBe(42)
    expect(daysUntil('2026-04-12', at(2026, 4, 15))).toBe(-3)
  })

  it('says it in words', () => {
    expect(countdownText(0)).toBe('Today')
    expect(countdownText(1)).toBe('Tomorrow')
    expect(countdownText(-1)).toBe('Yesterday')
    expect(countdownText(13)).toBe('in 13 days')
    expect(countdownText(47)).toBe('in 6 weeks')
    expect(countdownText(-3)).toBe('3 days ago')
  })
})

describe('campaign period', () => {
  const c = campaign() // Mon 5 Jan – Sun 12 Apr 2026: 98 days, 14 weeks

  it('knows the week it is in', () => {
    expect(campaignPeriod(c, at(2026, 1, 1))).toMatchObject({ state: 'upcoming', week: 1, elapsedDays: 0, totalWeeks: 14 })
    expect(campaignPeriod(c, at(2026, 1, 5, 8))).toMatchObject({ state: 'active', week: 1, elapsedDays: 0 })
    expect(campaignPeriod(c, at(2026, 1, 12))).toMatchObject({ state: 'active', week: 2, elapsedDays: 7 })
    expect(campaignPeriod(c, at(2026, 4, 12, 20))).toMatchObject({ state: 'active', week: 14, daysLeft: 0 })
    expect(campaignPeriod(c, at(2026, 5, 1))).toMatchObject({ state: 'finished', week: 14, fraction: 1 })
  })

  it('says where it is in words', () => {
    expect(campaignStateText(campaignPeriod(c, at(2026, 1, 4)))).toBe('Starts tomorrow')
    expect(campaignStateText(campaignPeriod(c, at(2025, 12, 1)))).toBe('Starts in 5 weeks')
    expect(campaignStateText(campaignPeriod(c, at(2026, 3, 1)))).toBe('Week 8 of 14')
    expect(campaignStateText(campaignPeriod(c, at(2026, 4, 13)))).toBe('Finished')
  })

  it('totals each week, leaving out excluded activities', () => {
    const run = { sport: 'running', duration_seconds: 3600, distance_meters: 10000 }
    const weeks = campaignWeeks(
      c,
      [
        { ...run, date: '2026-01-05T07:00:00' },
        { ...run, date: '2026-01-11T18:00:00' },
        { ...run, date: '2026-01-12T07:00:00', sport: 'cycling', distance_meters: 40000 },
        { ...run, date: '2026-01-13T07:00:00', excluded: true },
        { ...run, date: '2026-04-13T07:00:00' }, // after the campaign
      ],
      at(2026, 1, 14),
    )
    expect(weeks).toHaveLength(14)
    expect(weeks[0]).toMatchObject({ number: 1, count: 2, seconds: 7200, meters: 20000, current: false, future: false })
    expect(weeks[0].disciplines.Run).toBe(7200)
    expect(weeks[1]).toMatchObject({ count: 1, current: true })
    expect(weeks[1].disciplines.Bike).toBe(3600)
    expect(weeks[2]).toMatchObject({ count: 0, future: true })
  })

  it('counts Monday-to-Sunday weeks, whatever weekday the first day is', () => {
    // Wednesday 7 to Tuesday 20 January: the weeks of Monday 5, 12 and 19
    const c = campaign({ start_date: '2026-01-07', end_date: '2026-01-20' })
    const weeks = campaignWeeks(c, [
      { date: '2026-01-11T23:00:00', sport: 'running', duration_seconds: 60, distance_meters: 0 },
      { date: '2026-01-12T06:00:00', sport: 'running', duration_seconds: 60, distance_meters: 0 },
      { date: '2026-01-18T06:00:00', sport: 'running', duration_seconds: 60, distance_meters: 0 },
    ], at(2026, 1, 7))
    expect(weeks.map((w) => w.start.getDay())).toEqual([1, 1, 1])
    expect(weeks.map((w) => w.start.getDate())).toEqual([5, 12, 19])
    expect(weeks.map((w) => w.count)).toEqual([1, 2, 0])
    expect(campaignPeriod(c, at(2026, 1, 12)).week).toBe(2)
    expect(campaignPeriod(c, at(2026, 1, 11)).week).toBe(1)
  })
})

describe('goal form', () => {
  it('reads a goal back the way it was typed', () => {
    const f = goalForm(goal({ campaign_id: 4, location: 'Rotterdam' }))
    expect(f).toMatchObject({ distance: '42.195', target: '3:15:00', date: '12-04-2026', campaignId: '4' })
    expect(goalForm(null, 7)).toMatchObject({ campaignId: '7', priority: 'B' })
    expect(goalForm(null).priority).toBe('A')
    expect(goalForm(null, 7, 'cycling').sport).toBe('cycling')
    expect(goalForm(goal({ sport: 'swimming', distance_meters: 1500 })).distance).toBe('1500')
  })

  it('makes the API body', () => {
    const result = goalPayload(form({ distance: '42,195', target: '3:15:00', location: ' Rotterdam ' }))
    expect(result).toEqual({
      payload: {
        kind: 'race',
        name: 'Rotterdam',
        sport: 'running',
        distance_meters: 42195,
        legs: null,
        target_seconds: 11700,
        record: null,
        target_amount: null,
        date: '2026-04-12',
        location: 'Rotterdam',
        priority: 'A',
        notes: null,
        campaign_id: null,
      },
    })
  })

  it('turns a target pace into a time', () => {
    const result = goalPayload(form({ distance: '10', targetMode: 'pace', target: '4:30' }))
    expect('payload' in result && result.payload.target_seconds).toBe(2700)
    expect(timeFromPace('1:40', 1500, 'swimming')).toBe(1500)
    expect(paceFromTime(2700, 10000, 'running')).toBe('4:30')
  })

  it('switches between time and pace', () => {
    const paced = switchTargetMode(form({ distance: '42.195', target: '3:15:00' }), 'pace')
    expect(paced).toMatchObject({ targetMode: 'pace', target: '4:37' })
    // The pace is rounded, but the time it came from is kept when nothing was typed
    expect(switchTargetMode(paced, 'time').target).toBe('3:15:00')
    const saved = goalPayload(paced)
    expect('payload' in saved && saved.payload.target_seconds).toBe(11700)
    // A typed pace counts as typed
    const typed = { ...paced, target: '4:37', exactSeconds: null }
    expect(switchTargetMode(typed, 'time').target).toBe('3:14:48')
    // Without a distance there is nothing to convert
    expect(switchTargetMode(form({ target: '3:15:00' }), 'pace').target).toBe('')
  })

  it('says what is wrong', () => {
    const error = (f: GoalForm) => ('error' in goalPayload(f) ? (goalPayload(f) as { error: string }).error : null)
    expect(error(form({ name: ' ' }))).toBe('Give the goal a name')
    expect(error(form({ date: '' }))).toBe('A race goal needs the race date')
    expect(error(form({ date: '31-02-2026' }))).toBe('Use dd-mm-yyyy for the date')
    expect(error(form({ distance: 'far' }))).toBe('The distance must be a number')
    expect(error(form({ target: '3:75' }))).toMatch(/M:SS/)
    expect(error(form({ targetMode: 'pace', target: '4:30' }))).toBe('A target pace needs a distance')
    expect(error(form({ kind: 'pr', distance: '7' }))).toBe('Pick the best effort to beat')
    expect(error(form({ kind: 'pr', distance: '5' }))).toBe('A new best effort needs a target time')
    expect(error(form({ kind: 'pr', distance: '5', target: '19:59' }))).toBeNull()
    expect(error(form({ kind: 'pr', distance: '5', date: '', target: '19:59' }))).toBe('A new best effort needs a deadline')
  })
})

describe('new best efforts', () => {
  const effort = (distance_meters: number, duration_seconds: number) => ({ distance_meters, duration_seconds, sport: 'running' }) as BestEffortRow

  it('finds the fastest effort per best-effort distance', () => {
    const bests = bestPerDistance([effort(5000, 1260), effort(5000, 1212), effort(10000, 2600), effort(7000, 2000)], 'running')
    expect(bests.get(5000)?.duration_seconds).toBe(1212)
    expect(bests.get(10000)?.duration_seconds).toBe(2600)
    expect([...bests.keys()]).toEqual([5000, 10000])
  })

  it('suggests round targets faster than the best', () => {
    expect(bestEffortTargets(1212).map((t) => t.seconds)).toEqual([1210, 1180, 1150])
    expect(bestEffortTargets(1200).map((t) => t.seconds)).toEqual([1190, 1170, 1140])
    expect(bestEffortTargets(5400).map((t) => t.seconds)).toEqual([5370, 5280, 5130])
    expect(bestEffortTargets(200).map((t) => t.seconds)).toEqual([195, 195 - 5, 190 - 5])
    expect(bestEffortTargets(1212).map((t) => t.label)).toEqual(['Beat it', 'A clear step', 'A big leap'])
  })

  it('names a new best effort after itself when left unnamed', () => {
    const result = goalPayload(form({ kind: 'pr', name: '', distance: '5', target: '19:45' }))
    expect('payload' in result && result.payload.name).toBe('5 km in 19:45')
  })
})

describe('the legs of a multisport race', () => {
  const HOFSTADE = [
    { sport: 'swimming', distance_meters: 500 },
    { sport: 'cycling', distance_meters: 30000 },
    { sport: 'running', distance_meters: 7700 },
  ]
  const typed = (...distances: string[]) => {
    const f = pickSport(form(), 'triathlon')
    return { ...f, legs: f.legs.map((l, i) => ({ ...l, distance: distances[i] ?? '' })) }
  }
  const payload = (f: GoalForm) => (goalPayload(f) as { payload: Record<string, unknown> }).payload

  it('saves a distance per leg and their total', () => {
    const f = typed('500', '30', '7,7')
    expect(payload(f)).toMatchObject({ sport: 'triathlon', distance_meters: 38200, legs: HOFSTADE })
    expect(legsTotalText(f)).toBe('Total 38.2 km')
    expect(goalPayload(typed('500', '30'))).toEqual({ error: 'Every leg needs a distance' })
    // Without any distance the race just has none
    expect(payload(typed())).toMatchObject({ distance_meters: null, legs: null })
    expect(payload(form({ distance: '10' })).legs).toBeNull()
  })

  it('fills in the legs of a common race', () => {
    for (const [sport, presets] of Object.entries(LEG_PRESETS)) {
      for (const [, legs] of presets) {
        const f = pickLegs(pickSport(form(), sport), legs)
        expect(payload(f).legs).toEqual(legs)
        expect(presets.filter(([, other]) => legsPicked(f, other))).toHaveLength(1)
      }
    }
  })

  it('finds the legs of a goal that only has a total', () => {
    const olympic = goal({ sport: 'triathlon', distance_meters: 51500 })
    expect(goalForm(olympic).legs.map((l) => l.distance)).toEqual(['1500', '40', '10'])
    // One with another total keeps it until its legs are filled in
    const own = goalForm(goal({ sport: 'triathlon', distance_meters: 38200 }))
    expect(own.legs.map((l) => l.distance)).toEqual(['', '', ''])
    expect(legsTotalText(own)).toMatch(/^Total 38.2 km, without/)
    expect(payload(own)).toMatchObject({ distance_meters: 38200, legs: null })
  })

  it('shows the legs, and no pace over all of them', () => {
    const race = goal({ sport: 'triathlon', distance_meters: 38200, legs: HOFSTADE, date: null })
    expect(goalSummary(race)).toBe('Swim 500 m, bike 30 km, run 7.7 km')
    expect(targetPace(race)).toBeNull()
    expect(goalForm(race).legs.map((l) => l.distance)).toEqual(['500', '30', '7.7'])
    expect(legNames(LEG_PRESETS.duathlon[0][1])).toEqual(['Run 1', 'Bike', 'Run 2'])
  })

  it('carries no distance or pace between a single sport and a multisport race', () => {
    const paced = form({ distance: '10', targetMode: 'pace', target: '4:30' })
    const tri = pickSport(paced, 'triathlon')
    expect(tri).toMatchObject({ distance: '', targetMode: 'time', target: '45:00' })
    expect(tri.legs.map((l) => l.sport)).toEqual(['swimming', 'cycling', 'running'])
    expect(pickSport(tri, 'running')).toMatchObject({ distance: '', legs: [] })
    expect(pickSport(paced, 'cycling')).toMatchObject({ distance: '10', legs: [] })
    // A new best effort in a triathlon beats the longest one, and has no legs
    const pr = pickSport(form({ kind: 'pr', distance: '5' }), 'triathlon')
    expect(payload({ ...pr, amount: '60' })).toMatchObject({ record: 'distance', distance_meters: null, legs: null })
    expect(payload({ ...pr, kind: 'race' })).toMatchObject({ distance_meters: null, legs: null })
  })

  it('adds, changes and removes the legs of a free multisport race', () => {
    let f = pickSport(typed('500', '30', '7.7'), 'multisport')
    expect(f.legs.map((l) => l.distance)).toEqual(['500', '30', '7.7'])
    f = addLeg(removeLeg(f, 1))
    expect(f.legs.map((l) => l.sport)).toEqual(['swimming', 'running', 'cycling'])
    // The distance typed stays the same distance in the new sport's unit
    expect(changeLeg(f, 0, { sport: 'running' }).legs[0]).toEqual({ sport: 'running', distance: '0.5' })
    expect(goalPayload(removeLeg(removeLeg(typed('500', '30', '7.7'), 2), 1))).toEqual({ error: 'A multisport race has at least two legs' })
  })
})

describe('record goals', () => {
  it('suggests round amounts beyond the record', () => {
    expect(recordTargets('elevation', 850, 'running').map((t) => t.meters)).toEqual([900, 950, 1100])
    expect(recordTargets('elevation', 120, 'running').map((t) => t.meters)).toEqual([130, 140, 150])
    expect(recordTargets('distance', 21100, 'running').map((t) => t.meters)).toEqual([25000, 30000, 35000])
    expect(recordTargets('distance', 12000, 'running').map((t) => t.meters)).toEqual([13000, 14000, 15000])
    expect(recordTargets('distance', 1500, 'swimming').map((t) => t.meters)).toEqual([1600, 1700, 1900])
  })

  it('makes the API body of a record goal, named after itself', () => {
    const result = goalPayload(form({ kind: 'pr', name: '', distance: '5', target: '19:45', record: 'elevation', amount: '900' }))
    expect('payload' in result && result.payload).toMatchObject({
      name: 'Climb 900 m in one go',
      record: 'elevation',
      target_amount: 900,
      distance_meters: null,
      target_seconds: null,
    })
    const long = goalPayload(form({ kind: 'pr', name: '', record: 'distance', amount: '25' }))
    expect('payload' in long && long.payload).toMatchObject({ name: '25 km in one go', target_amount: 25000 })
    expect(goalPayload(form({ kind: 'pr', record: 'distance', amount: '' }))).toEqual({ error: 'Set how far to go' })
    expect(goalPayload(form({ kind: 'pr', record: 'elevation', amount: 'x' }))).toEqual({ error: 'Set how much to climb' })
    // A race never beats a record
    const race = goalPayload(form({ distance: '10', record: 'elevation', amount: '900' }))
    expect('payload' in race && race.payload.record).toBeNull()
  })

  it('shows targets, results and margins', () => {
    const climb = goal({ kind: 'pr', record: 'elevation', target_amount: 900, result_amount: 850 })
    expect(goalTargetText(climb)).toBe('900 m')
    expect(goalResultText(climb)).toBe('850 m')
    expect(recordMargin(climb)).toBe(-50)
    expect(goalTargetText(goal({ kind: 'pr', record: 'distance', target_amount: 25000 }))).toBe('25 km')
    expect(goalTargetText(goal({ target_seconds: 3600 }))).toBe(formatDuration(3600))
    expect(goalSummary({ ...climb, date: null, location: null })).toBe('Most elevation')
    expect(goalForm(climb).amount).toBe('900')
  })
})

describe('goalDayText', () => {
  it('names the day a campaign builds up to', () => {
    expect(goalDayText(goal())).toBe('race day')
    expect(goalDayText(goal({ kind: 'pr', date: '2026-06-30' }))).toBe('the deadline')
    expect(goalDayText(goal({ kind: 'pr', date: null }))).toBe("the campaign's last day")
  })
})

describe('allowedPriorities', () => {
  it("keeps a campaign's A goal A and its other goals B or C", () => {
    expect(allowedPriorities(null, null)).toEqual(['A', 'B', 'C'])
    expect(allowedPriorities(null, 4)).toEqual(['B', 'C'])
    expect(allowedPriorities(goal({ campaign_id: 4, priority: 'A' }), 4)).toEqual(['A'])
    expect(allowedPriorities(goal({ campaign_id: 4, priority: 'C' }), 4)).toEqual(['B', 'C'])
    // Taken out of its campaign, it may be any
    expect(allowedPriorities(goal({ campaign_id: 4, priority: 'C' }), null)).toEqual(['A', 'B', 'C'])
    expect(allowedPriorities(goal({ campaign_id: null, priority: 'B' }), null)).toEqual(['A', 'B', 'C'])
  })
})

describe('joinableCampaigns', () => {
  const spring = { id: 1, start_date: '2026-01-05', end_date: '2026-04-12' }
  const autumn = { id: 2, start_date: '2026-06-01', end_date: '2026-09-27' }
  it('offers B and C goals the campaigns whose period holds their date', () => {
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01' }, [spring, autumn])).toEqual([spring])
    expect(joinableCampaigns({ priority: 'C', date: '2026-05-01' }, [spring, autumn])).toEqual([])
    expect(joinableCampaigns({ priority: 'A', date: '2026-03-01' }, [spring, autumn])).toEqual([])
    // A PR goal without a deadline may join any; a goal keeps its own campaign
    expect(joinableCampaigns({ priority: 'C', date: null }, [spring, autumn])).toEqual([spring, autumn])
    expect(joinableCampaigns({ priority: 'B', date: '2025-12-01', campaignId: 1 }, [spring, autumn])).toEqual([spring])
  })

  it("offers only the campaigns of the goal's sport", () => {
    const run = { ...spring, goals: [goal({ priority: 'A', sport: 'running' })] }
    const ride = { ...spring, id: 3, goals: [goal({ priority: 'A', sport: 'cycling' })] }
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01', sport: 'trail_running' }, [run, ride])).toEqual([run])
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01', sport: 'cycling' }, [run, ride])).toEqual([ride])
    // Not even its own campaign, once its sport has changed
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01', sport: 'swimming', campaignId: 1 }, [run, ride])).toEqual([])
    expect(goalSportsFor('trail_running', ['running', 'trail_running', 'cycling'])).toEqual(['running', 'trail_running'])
  })
  it('takes swims, rides and runs on the way to a multisport race, not the reverse', () => {
    const at = (id: number, sport: string) => ({ id, start_date: '2026-01-01', end_date: '2026-04-12', goals: [{ priority: 'A' as const, date: '2026-04-12', sport }] })
    const [tri, run] = [at(1, 'triathlon'), at(2, 'running')]
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01', sport: 'running' }, [tri, run])).toEqual([tri, run])
    expect(joinableCampaigns({ priority: 'B', date: '2026-03-01', sport: 'duathlon' }, [tri, run])).toEqual([tri])
    expect(goalSportsFor('triathlon', ['running', 'swimming', 'cycling', 'hiking', 'duathlon'])).toEqual(['running', 'swimming', 'cycling', 'duathlon'])
  })
})

describe('campaign form', () => {
  it('runs a new campaign the 16 weeks up to its goal', () => {
    const g = goal()
    expect(campaignForm(null, g)).toEqual({ name: '', start: '22-12-2025', end: '12-04-2026', notes: '', goalId: g.id })
    // Thursday 1 January: from the Monday of that week, 16 full weeks
    expect(campaignForm(null, null, at(2026, 1, 1))).toMatchObject({ start: '29-12-2025', end: '19-04-2026', goalId: null })
  })

  it('makes the API body', () => {
    expect(campaignPayload({ name: '', start: '05-01-2026', end: '12-04-2026', notes: '', goalId: 3 })).toEqual({
      payload: { name: null, start_date: '2026-01-05', end_date: '2026-04-12', notes: null, goal_id: 3 },
    })
    // Editing sends no goal
    expect(campaignPayload({ name: 'Base', start: '05-01-2026', end: '12-04-2026', notes: '', goalId: null })).toEqual({
      payload: { name: 'Base', start_date: '2026-01-05', end_date: '2026-04-12', notes: null },
    })
    expect(campaignPayload({ name: 'Base', start: '05-01-2026', end: '01-01-2026', notes: '', goalId: null })).toEqual({
      error: 'The campaign cannot end before it starts',
    })
    expect(campaignPayload({ name: 'x', start: 'soon', end: '12-04-2026', notes: '', goalId: null })).toEqual({
      error: 'Use dd-mm-yyyy for the dates',
    })
  })
})

describe('timeline', () => {
  it('is empty without campaigns or dated goals', () => {
    expect(timelineLayout([], [goal({ kind: 'pr', date: null })])).toBeNull()
  })

  it('puts overlapping campaigns in their own lanes, goals on their campaign', () => {
    const spring = campaign({ id: 1, start_date: '2026-01-05', end_date: '2026-04-12' })
    const overlap = campaign({ id: 2, start_date: '2026-03-01', end_date: '2026-05-31' })
    const autumn = campaign({ id: 3, start_date: '2026-06-01', end_date: '2026-09-27' })
    const race = goal({ campaign_id: 1, date: '2026-04-12' })
    const loose = goal({ campaign_id: null, date: '2026-07-01' })
    const layout = timelineLayout([autumn, overlap, spring], [race, loose], at(2026, 2, 1))!
    expect(layout.bars.map((b) => [b.campaign.id, b.lane])).toEqual([
      [1, 0],
      [2, 1],
      [3, 0],
    ])
    expect(layout.lanes).toBe(3)
    expect(layout.markers.map((m) => [m.goal.id, m.lane])).toEqual([
      [race.id, 0],
      [loose.id, 2],
    ])
    // Two weeks around the first and last day
    expect(layout.start).toEqual(at(2025, 12, 22))
    expect(layout.end).toEqual(at(2026, 10, 11))
    const bar = layout.bars[0]
    expect(bar.state).toBe('active')
    expect(bar.left).toBeCloseTo((14 / 293) * 100)
    expect(bar.width).toBeCloseTo((98 / 293) * 100)
    expect(layout.today).toBeCloseTo((41 / 293) * 100)
    expect(layout.ticks[0]).toEqual({ left: expect.closeTo((10 / 293) * 100), label: '2026', year: true })
    expect(layout.ticks.map((t) => t.label)).toEqual(['2026', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'])
  })

  it('shows at least six months, and the year around today when asked', () => {
    const short = campaign({ start_date: '2026-03-02', end_date: '2026-03-29' })
    const layout = timelineLayout([short], [], at(2026, 3, 10))!
    expect((layout.end.getTime() - layout.start.getTime()) / 86400000).toBeGreaterThanOrEqual(180)
    const year = timelineLayout([campaign({ start_date: '2024-01-01', end_date: '2024-03-01' })], [], at(2026, 3, 10), 'year')!
    expect(year.bars).toEqual([])
    expect(year.today).toBeCloseTo(50, 0)
  })

  it('stacks goals on the same day in extra rows under their lane', () => {
    const spring = campaign({ id: 1, start_date: '2026-01-05', end_date: '2026-04-12' })
    const overlap = campaign({ id: 2, start_date: '2026-03-01', end_date: '2026-05-31' })
    const a = goal({ id: 10, campaign_id: 1, date: '2026-04-12' })
    const b = goal({ id: 11, campaign_id: 1, date: '2026-04-12' })
    const c = goal({ id: 12, campaign_id: 1, date: '2026-04-05' })
    const d = goal({ id: 13, campaign_id: null, date: '2026-07-01' })
    const e = goal({ id: 14, campaign_id: null, date: '2026-07-01' })
    const layout = timelineLayout([spring, overlap], [a, b, c, d, e], at(2026, 2, 1))!
    expect(layout.bars.map((bar) => [bar.campaign.id, bar.lane])).toEqual([
      [1, 0],
      [2, 2],
    ])
    expect(layout.markers.map((m) => [m.goal.id, m.lane])).toEqual([
      [10, 0],
      [11, 1],
      [12, 0],
      [13, 3],
      [14, 4],
    ])
    expect(layout.lanes).toBe(5)
  })

  it('shows a PR goal without a deadline on the day it was reached', () => {
    const pr = goal({ kind: 'pr', date: null, result_date: '2026-02-01T08:00:00', status: 'achieved' })
    const layout = timelineLayout([], [pr], at(2026, 3, 1))!
    expect(layout.markers).toHaveLength(1)
    expect(layout.lanes).toBe(1)
  })
})

describe('next goals', () => {
  const today = at(2026, 12, 3)
  it('puts the next A goal first, and mentions a goal before it', () => {
    const seville = goal({ name: 'Seville', date: '2027-02-21', status: 'upcoming' })
    const egmond = goal({ name: 'Egmond', date: '2027-01-10', priority: 'B', status: 'upcoming' })
    const past = goal({ name: 'Berlin', date: '2026-09-27', status: 'achieved' })
    expect(nextGoals([past, seville, egmond], today)).toEqual({ main: seville, sooner: egmond })
  })
  it('falls back to any open goal, and has none without one', () => {
    const pr = goal({ kind: 'pr', date: null, priority: 'C', status: 'upcoming' })
    expect(nextGoals([pr], today)).toEqual({ main: pr, sooner: null })
    expect(nextGoals([goal({ status: 'missed' })], today)).toEqual({ main: null, sooner: null })
  })
})

describe('bestEffortPick', () => {
  const pr = (fields: Partial<GoalForm>) => form({ kind: 'pr', ...fields })
  it('keeps the pick a sport has, else takes its 5 km or the longest activity', () => {
    expect(bestEffortPick(pr({ distance: '10' }), 'trail_running').distance).toBe('10')
    expect(bestEffortPick(pr({ distance: '42.195' }), 'cycling').distance).toBe('5')
    expect(bestEffortPick(pr({ distance: '5' }), 'hiking')).toMatchObject({ sport: 'hiking', record: 'distance' })
    expect(bestEffortPick(pr({ record: 'elevation' }), 'hiking')).toMatchObject({ sport: 'hiking', record: 'elevation' })
  })
})
