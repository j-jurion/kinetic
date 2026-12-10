// Pins what running campaigns suggest (weekly sessions, schemes, campaign lengths) on a few
// fixed runners, so moving the running rules into a sport profile cannot change them unseen.
// An intended change to the suggestions updates these snapshots on purpose (vitest -u).

import { describe, expect, it } from 'vitest'
import { suggestCampaignLength, suggestSchemes } from '../../src/goals/campaignSchemes'
import { suggestedWeek } from '../../src/goals/suggestedWeek'
import { addDays, dayKey } from '../../src/training/training'
import type { BestEffortRow, CampaignScheme, Goal, TrainingActivity } from '../../src/core/types'
import { trainingActivity } from '../factories'

const day = (s: string) => new Date(`${s}T00:00:00`)
const iso = (d: Date) => `${dayKey(d)}T08:00:00`

function goal(fields: Partial<Goal> = {}): Goal {
  return {
    id: 1,
    campaign_id: 1,
    campaign_name: null,
    kind: 'race',
    name: 'City Half',
    sport: 'running',
    distance_meters: 21097.5,
    target_seconds: null,
    date: '2026-04-26',
    location: null,
    priority: 'A',
    notes: null,
    activity_id: null,
    marked_race: false,
    created_at: '2025-12-01T00:00:00',
    status: 'upcoming',
    result_seconds: null,
    result_activity_id: null,
    result_date: null,
    ...fields,
  } as Goal
}

/** 16 weeks: 5 Jan through 26 Apr 2026, race on the last day. */
const CAMPAIGN = { start_date: '2026-01-05', end_date: '2026-04-26' }
const START = day('2026-01-05')

const SCHEME: CampaignScheme = { key: 'balanced', runs_per_week: 4, peak_weekly_meters: 50000, ramp: 0.07, hard_build: 1, hard_peak: 2 }

/** Runs before `until`: `perWeek` metres a week in 4 runs, a 5 km effort every week, a ride now and then. */
function runner(until: Date, perWeek = 30000, seconds5k = 1500, weeks = 26) {
  const activities: TrainingActivity[] = []
  const efforts: BestEffortRow[] = []
  const from = addDays(until, -weeks * 7)
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDays(from, i)
    if (i % 7 === 1 || i % 7 === 3 || i % 7 === 5 || i % 7 === 6) {
      const meters = perWeek / 4
      activities.push(
        trainingActivity({ id: i, date: iso(d), distance_meters: meters, moving_seconds: meters / 3.3, avg_speed_ms: 3.3, avg_heart_rate: 150, load: (meters / 1000) * 6 }),
      )
    }
    if (i % 14 === 2) {
      activities.push(trainingActivity({ id: 10000 + i, sport: 'cycling', date: iso(d), distance_meters: 40000, moving_seconds: 5000, avg_speed_ms: 8, load: 60 }))
    }
    if (i % 7 === 6) {
      efforts.push({
        id: i, activity_id: i, sport: 'running', distance_meters: 5000, duration_seconds: seconds5k, date: iso(d), year: d.getFullYear(),
        activity_name: 'Run', kind: 'training', is_race: false, elevation_gain_meters: null, parent_sport: null,
      })
    }
  }
  return { activities, efforts }
}

/** Dates as days, so snapshots do not depend on the time zone. */
function plain(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, function (key, v) {
    const raw = (this as Record<string, unknown>)[key]
    return raw instanceof Date ? dayKey(raw) : v
  }))
}

const GOALS: [string, Partial<Goal>][] = [
  ['5 km with target', { name: 'Park 5k', distance_meters: 5000, target_seconds: 1380 }],
  ['half without target', {}],
  ['half with target', { target_seconds: 6300 }],
  ['marathon with target', { name: 'Marathon', distance_meters: 42195, target_seconds: 12600 }],
]
// A day in each phase of the 16 weeks, race week included
const DAYS = ['2026-01-07', '2026-02-18', '2026-03-25', '2026-04-08', '2026-04-15', '2026-04-22']

describe('running suggestions stay as they are', () => {
  for (const [name, fields] of GOALS) {
    for (const today of DAYS) {
      it(`suggested week: ${name}, ${today}`, () => {
        const now = day(today)
        const { activities } = runner(now)
        const main = goal(fields)
        expect(plain(suggestedWeek(CAMPAIGN, main, activities, { today: now }))).toMatchSnapshot()
        expect(plain(suggestedWeek(CAMPAIGN, main, activities, { today: now, scheme: SCHEME, predictedSeconds: 6600 }))).toMatchSnapshot()
      })
    }
  }

  it('suggested week from little running, and without a goal or with a non-running one', () => {
    const now = day('2026-01-21')
    const { activities } = runner(now, 6000)
    expect(plain(suggestedWeek(CAMPAIGN, goal(), activities, { today: now }))).toMatchSnapshot()
    expect(plain(suggestedWeek(CAMPAIGN, null, activities, { today: now }))).toMatchSnapshot()
    expect(plain(suggestedWeek(CAMPAIGN, goal({ sport: 'swimming', distance_meters: 1500 }), activities, { today: now }))).toMatchSnapshot()
  })

  for (const [name, fields] of GOALS) {
    it(`schemes: ${name}`, () => {
      const { activities, efforts } = runner(START)
      const main = goal(fields)
      const campaign = { ...CAMPAIGN, goals: [main] }
      expect(plain(suggestSchemes(campaign, main, activities, { today: START, chosen: SCHEME }))).toMatchSnapshot()
      expect(plain(suggestSchemes(campaign, main, activities, { today: START, efforts, maxHr: 190 }))).toMatchSnapshot()
      expect(plain(suggestSchemes(campaign, main, runner(START, 8000).activities, { today: START }))).toMatchSnapshot()
    })
  }

  for (const [name, fields] of GOALS) {
    it(`campaign length: ${name}`, () => {
      const today = day('2025-12-01')
      const { activities, efforts } = runner(today)
      const main = goal(fields)
      expect(plain(suggestCampaignLength(main, activities, { today }))).toMatchSnapshot()
      expect(plain(suggestCampaignLength(main, activities, { today, efforts, maxHr: 190 }))).toMatchSnapshot()
    })
  }

  it('campaign length without a running race', () => {
    const today = day('2025-12-01')
    const { activities } = runner(today)
    expect(plain(suggestCampaignLength(goal({ sport: 'swimming', distance_meters: 1500 }), activities, { today }))).toMatchSnapshot()
    expect(plain(suggestCampaignLength(null, activities, { today }))).toMatchSnapshot()
  })
})
