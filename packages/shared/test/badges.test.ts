import { describe, expect, it } from 'vitest'
import { badgeIcons, badgeTitle, type ActivityBadge } from '../src/badges'
import { BRONZE, GOLD, SILVER } from '../src/format'

const pr = (rank: number, distance: number): ActivityBadge => ({ type: 'pr', rank, sport: 'running', distance_meters: distance, seconds: 1200 })

describe('badgeTitle', () => {
  it('says what a badge stands for', () => {
    expect(badgeTitle(pr(1, 5000))).toBe('Personal record: 5 km in 20:00')
    expect(badgeTitle(pr(2, 5000))).toBe('2nd fastest ever: 5 km in 20:00')
    expect(badgeTitle({ type: 'podium', rank: 3, scope: 'age_group', age_group: 'M35' })).toBe('Podium: 3rd in age group M35')
    expect(badgeTitle({ type: 'friends', count: 3, names: ['Ann', 'Tom', 'Zoe'] })).toBe('With Ann, Tom & Zoe')
  })
})

describe('badgeIcons', () => {
  it('gives one icon per kind of badge, coloured by its best medal', () => {
    const icons = badgeIcons([
      { type: 'podium', rank: 3, scope: 'overall', age_group: null },
      pr(2, 42195),
      pr(3, 10000),
      { type: 'friends', count: 1, names: ['Ann'] },
    ])
    expect(icons.map((i) => [i.icon, i.color])).toEqual([
      ['military_tech', BRONZE],
      ['military_tech', SILVER],
      ['group', '#ec4899'],
    ])
    expect(icons.map((i) => i.place)).toEqual([3, undefined, undefined])
    expect(icons[1].title).toBe('2nd fastest ever: Marathon in 20:00\n3rd fastest ever: 10 km in 20:00')
    expect(badgeIcons([pr(1, 5000)])[0].color).toBe(GOLD)
    // A season best is the best of its year: always gold
    const best = badgeIcons([{ type: 'season_best', year: 2025, sport: 'running', distance_meters: 5000, seconds: 1300 }])
    expect(best.map((i) => [i.icon, i.color])).toEqual([['military_tech', GOLD]])
  })

  it('shows nothing without badges', () => {
    expect(badgeIcons(undefined)).toEqual([])
  })
})
