import { describe, expect, it } from 'vitest'
import { monthCalendar } from '../../src/activities/dashboard'
import type { ActivityRow } from '../../src/core/types'

const activity = (id: number, date: string, sport = 'running', distance: number | null = 10_000): ActivityRow => ({
  id, name: `Activity ${id}`, sport, kind: 'training', intensity: null, date, duration_seconds: 3600,
  distance_meters: distance, elevation_gain_meters: null, avg_heart_rate: null, max_heart_rate: null,
  avg_speed_ms: null, max_speed_ms: null, avg_cadence: null, avg_power: null, calories: null, notes: null,
  parent_id: null, garmin_activity_id: null, has_route: false,
})

describe('monthCalendar', () => {
  it('lays the month out in Monday-first weeks', () => {
    // December 2026 starts on a Tuesday and ends on a Thursday
    const cal = monthCalendar([], new Date(2026, 11, 11), new Date(2026, 11, 11))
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
})
