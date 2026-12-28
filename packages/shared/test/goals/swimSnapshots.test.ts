// Pins what swimming campaigns suggest on a fixed swimmer, as runningSnapshots.test.ts does for
// running, so a change for another sport cannot change them unseen.

import { describe, expect, it } from 'vitest'
import { suggestCampaignLength, suggestSchemes } from '../../src/goals/campaignSchemes'
import { suggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { Goal, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }

const goal = (distance_meters: number, target_seconds: number | null) =>
  ({ id: 1, campaign_id: 1, kind: 'race', name: 'Swim', sport: 'swimming', distance_meters, target_seconds, date: '2026-04-26', priority: 'A' }) as Goal

/** Three swims a week, `perWeek` metres together, in the 12 weeks before `until`. */
function swimmer(until: Date, perWeek: number): TrainingActivity[] {
  return Array.from({ length: 84 }, (_, i) => i)
    .filter((i) => i % 7 === 1 || i % 7 === 3 || i % 7 === 5)
    .map((i) =>
      trainingActivity({ id: i, name: 'Swim', sport: 'swimming', date: `${dayKey(addDays(until, i - 84))}T08:00:00`, distance_meters: perWeek / 3, moving_seconds: perWeek / 2.7, load: 40 }),
    )
}

/** Dates as days, so snapshots do not depend on the time zone. */
const plain = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, function (key, v) {
    const raw = (this as Record<string, unknown>)[key]
    return raw instanceof Date ? dayKey(raw) : v
  }))

describe('swimming suggestions stay as they are', () => {
  for (const [name, main] of [['1500 m', goal(1500, 1500)], ['3.8 km', goal(3800, null)]] as const) {
    for (const today of ['2026-01-07', '2026-03-04', '2026-04-08', '2026-04-22']) {
      it(`suggested week: ${name}, ${today}`, () => {
        expect(plain(suggestedWeek(CAMPAIGN, main, swimmer(day(today), 6000), { today: day(today) }))).toMatchSnapshot()
      })
    }
    it(`schemes and length: ${name}`, () => {
      const start = day('2026-01-05')
      expect(plain(suggestSchemes({ ...CAMPAIGN, goals: [main] }, main, swimmer(start, 6000), { today: start }))).toMatchSnapshot()
      expect(plain(suggestCampaignLength(main, swimmer(start, 6000), { today: start }))).toMatchSnapshot()
    })
  }
})
