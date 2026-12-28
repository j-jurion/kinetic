import { describe, expect, it } from 'vitest'
import { monthCalendar } from '../../src/activities/dashboard'
import type { ActivityRow, Campaign, Goal } from '../../src/core/types'

const activity = (id: number, date: string, sport = 'running', distance: number | null = 10_000): ActivityRow => ({
  id, name: `Activity ${id}`, sport, kind: 'training', intensity: null, date, duration_seconds: 3600,
  distance_meters: distance, elevation_gain_meters: null, avg_heart_rate: null, max_heart_rate: null,
  avg_speed_ms: null, max_speed_ms: null, avg_cadence: null, avg_power: null, calories: null, notes: null,
  parent_id: null, garmin_activity_id: null, has_route: false, swim_location: null, pool_length_meters: null,
})

const goal = (id: number, date: string | null, priority: Goal['priority'] = 'A'): Goal => ({
  id, kind: 'race', name: `Goal ${id}`, sport: 'running', distance_meters: 42195, target_seconds: null, record: null,
  target_amount: null, date, location: null, priority, notes: null, campaign_id: null, campaign_name: null,
  activity_id: null, marked_race: false, created_at: '2026-01-01T00:00:00', status: 'upcoming', result_seconds: null,
  result_amount: null, result_activity_id: null, result_date: null,
})

const campaign = (id: number, start_date: string, end_date: string): Campaign => ({
  id, name: `Campaign ${id}`, start_date, end_date, notes: null, scheme: null, created_at: '2026-01-01T00:00:00',
  updated_at: '2026-01-01T00:00:00', goals: [], activity_count: 0, distance_meters: 0, duration_seconds: 0,
  elevation_gain_meters: 0,
})

describe('monthCalendar', () => {
  it('lays the month out in Monday-first weeks', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday
    const cal = monthCalendar([], new Date(2026, 11, 11), { today: new Date(2026, 11, 11) })
    expect(cal.weeks).toHaveLength(5)
    expect(cal.weeks.every((w) => w.length === 7)).toBe(true)
    expect(cal.weeks[0][0].date).toEqual(new Date(2026, 10, 30))
    expect(cal.weeks[0][0].inMonth).toBe(false)
    expect(cal.weeks[0][1].date).toEqual(new Date(2026, 11, 1))
    expect(cal.weeks[4][6].date).toEqual(new Date(2027, 0, 3))
    expect(cal.weeks[1][4].isToday).toBe(true)
    expect(cal.weeks.flat().filter((d) => d.isToday)).toHaveLength(1)
  })

  it('puts activities on their day and counts only the month itself', () => {
    const cal = monthCalendar(
      [
        activity(1, '2026-12-03T18:00:00', 'cycling', 30_000),
        activity(2, '2026-12-03T07:00:00'),
        activity(3, '2026-12-10T07:00:00', 'running', null),
        activity(4, '2026-11-30T07:00:00', 'swimming'),
      ],
      new Date(2026, 11, 1),
    )
    const dec3 = cal.weeks[0][3]
    expect(dec3.activities.map((a) => a.id)).toEqual([2, 1])
    expect(cal.weeks[0][0].activities.map((a) => a.id)).toEqual([4])
    expect(cal.count).toBe(3)
    expect(cal.activeDays).toBe(2)
    expect(cal.meters).toBe(40_000)
    expect(cal.sports).toEqual(['running', 'cycling'])
  })

  it('lists virtual rides apart from cycling', () => {
    const cal = monthCalendar(
      [activity(1, '2026-12-03T18:00:00', 'cycling'), { ...activity(2, '2026-12-04T18:00:00', 'cycling'), is_virtual: true }],
      new Date(2026, 11, 1),
    )
    expect(cal.sports).toEqual(['cycling', 'virtual_cycling'])
  })

  it('puts goals on their day, A goals first', () => {
    const cal = monthCalendar([], new Date(2026, 11, 1), { goals: [goal(1, '2026-12-20', 'C'), goal(2, '2026-12-20'), goal(3, null), goal(4, '2027-03-01')] })
    const dec20 = cal.weeks[2][6]
    expect(dec20.date).toEqual(new Date(2026, 11, 20))
    expect(dec20.goals.map((g) => g.id)).toEqual([2, 1])
    expect(cal.weeks.flat().flatMap((d) => d.goals)).toHaveLength(2)
  })

  it('runs campaigns through their days, in lanes when they overlap', () => {
    const cal = monthCalendar([], new Date(2026, 11, 1), {
      campaigns: [
        campaign(1, '2026-10-01', '2026-12-09'),
        campaign(2, '2026-12-07', '2027-04-12'),
        campaign(3, '2026-12-10', '2026-12-15'),
        campaign(4, '2026-09-01', '2026-11-29'),
        campaign(5, '2027-01-04', '2027-02-01'),
      ],
    })
    // Campaign 4 ends before the first Monday shown, campaign 5 starts after the last Sunday
    expect(cal.campaigns.map((c) => [c.campaign.id, c.lane])).toEqual([[1, 0], [2, 1], [3, 0]])
    expect(cal.lanes).toBe(2)
    const dec9 = cal.weeks[1][2]
    expect(dec9.campaigns.map((c) => [c.campaign.id, c.ends])).toEqual([[1, true], [2, false]])
    const dec10 = cal.weeks[1][3]
    expect(dec10.campaigns.map((c) => [c.campaign.id, c.starts])).toEqual([[2, false], [3, true]])
    expect(cal.weeks[0][0].campaigns.map((c) => c.campaign.id)).toEqual([1])
  })
})
