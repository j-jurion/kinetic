import { describe, expect, it } from 'vitest'
import { POWER_METRICS, STANDOUT_METRICS, TOP_METRICS, powerDetail, topActivitiesUrl } from '../../src/training/topMetrics'

describe('top metrics', () => {
  it('lists every ranking as a standout or a power record', () => {
    expect([...STANDOUT_METRICS, ...POWER_METRICS].sort()).toEqual(Object.keys(TOP_METRICS).sort())
  })

  it('shows power in whole watts, with W/kg next to it and no total', () => {
    const config = TOP_METRICS['power-20min']
    expect(config.format(251.6)).toBe('252 W')
    expect(config.other.format(3.4)).toBe('3.40')
    expect(config.total).toBeUndefined()
  })

  it('leaves W/kg out without a weight', () => {
    expect(powerDetail({ watts_per_kg: 3.4 })).toBe('3.40 W/kg')
    expect(powerDetail({ watts_per_kg: null })).toBeUndefined()
  })

  it('links to the ranking of a power record', () => {
    expect(topActivitiesUrl('power-60min', 'cycling', 2026)).toMatch(/^\/best-efforts\/top\/power-60min\?/)
  })
})
