import { describe, expect, it } from 'vitest'
import { badgeView, compactBadges, shortDistance, type ActivityBadge } from '../src/badges'

const pr = (rank: number, distance: number): ActivityBadge => ({ type: 'pr', rank, sport: 'running', distance_meters: distance, seconds: 1200 })

describe('shortDistance', () => {
  it('writes standard distances in a few characters', () => {
    expect(shortDistance(5000, 'running')).toBe('5K')
    expect(shortDistance(21097.5, 'running')).toBe('Half')
    expect(shortDistance(42195, 'running')).toBe('Marathon')
    expect(shortDistance(1609.34, 'running')).toBe('Mile')
    expect(shortDistance(400, 'running')).toBe('400m')
    expect(shortDistance(1500, 'swimming')).toBe('1500m')
  })
})

describe('badgeView', () => {
  it('reads in full on the activity page', () => {
    expect(badgeView(pr(1, 5000)).label).toBe('PR · 5 km · 20:00')
    expect(badgeView(pr(2, 5000)).label).toBe('2nd fastest · 5 km · 20:00')
    expect(badgeView({ type: 'podium', rank: 3, scope: 'age_group', age_group: 'M35' }).label).toBe('Podium · 3rd in age group M35')
    expect(badgeView({ type: 'friends', count: 4, names: ['Ann', 'Bob', 'Tom', 'Zoe'] }).label).toBe('With Ann, Bob & 2 more')
    expect(badgeView(pr(1, 5000)).url).toBe('/best-efforts/5000?sport=running')
  })
})

describe('compactBadges', () => {
  it('gives one short chip per kind of badge, with the others counted', () => {
    const views = compactBadges([
      { type: 'podium', rank: 1, scope: 'overall', age_group: null },
      pr(1, 42195),
      pr(1, 10000),
      pr(2, 5000),
      { type: 'friends', count: 2, names: ['Ann', 'Zoe'] },
    ])
    expect(views.map((v) => [v.tone, v.label])).toEqual([
      ['gold', '1st place'],
      ['gold', 'PR Marathon +2'],
      ['friends', '2'],
    ])
    expect(views[1].title.split('\n')).toHaveLength(3)
  })

  it('shows nothing without badges', () => {
    expect(compactBadges(undefined)).toEqual([])
  })
})
