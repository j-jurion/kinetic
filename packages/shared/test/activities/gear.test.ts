import { describe, expect, it } from 'vitest'
import { defaultForLabel, gearChoices, gearForm, gearKm, gearPayload, gearUseLabel, wear, wearLabel } from '../../src/activities/gear'
import { readGearCsv, readActivitiesCsv } from '../../src/imports/stravaImport'
import type { Gear } from '../../src/core/types'

const gear = (fields: Partial<Gear> = {}): Gear => ({
  id: 1, name: 'Pegasus', kind: 'shoes', brand: null, model: null, sports: [], start_distance_meters: 0,
  max_distance_meters: null, retired: false, notes: null, garmin_uuid: null, created_at: '2026-01-01T00:00:00',
  activity_count: 0, activity_distance_meters: 0, distance_meters: 0, duration_seconds: 0, elevation_gain_meters: 0,
  first_used: null, last_used: null, ...fields,
})

describe('gear', () => {
  it('shows distance and wear', () => {
    expect(gearKm(5430)).toBe('5.4 km')
    expect(gearKm(1234_400)).toBe('1,234 km')
    expect(wear(gear({ distance_meters: 100 }))).toBeNull()
    expect(wear(gear({ distance_meters: 600_000, max_distance_meters: 700_000 }))?.level).toBe('warn')
    expect(wear(gear({ distance_meters: 750_000, max_distance_meters: 700_000 }))?.level).toBe('over')
    expect(wearLabel(gear({ distance_meters: 500_000, max_distance_meters: 700_000 }))).toBe('200 km left of 700 km')
    expect(wearLabel(gear({ distance_meters: 750_000, max_distance_meters: 700_000 }))).toBe('50 km past 700 km')
  })

  it('describes use and defaults', () => {
    expect(gearUseLabel(gear())).toBe('Not used yet')
    expect(gearUseLabel(gear({ activity_count: 1, last_used: '2026-01-03T10:00:00' }))).toMatch(/^1 activity · last used/)
    expect(defaultForLabel(gear({ sports: ['running', 'trail_running'] }))).toBe('Default for Running, Trail running')
    expect(defaultForLabel(gear({ sports: ['running'], retired: true }))).toBe('')
  })

  it('offers gear for the sport first and hides retired gear', () => {
    const list = [
      gear({ id: 1, name: 'Bike', kind: 'bike' }),
      gear({ id: 2, name: 'Old shoes', retired: true }),
      gear({ id: 3, name: 'Shoes' }),
    ]
    expect(gearChoices(list, 'running').map((g) => g.id)).toEqual([3, 1])
    expect(gearChoices(list, 'cycling', 2).map((g) => g.id)).toEqual([1, 3, 2])
  })

  it('round-trips the form in kilometres', () => {
    const form = gearForm(gear({ start_distance_meters: 12_300, max_distance_meters: 800_000, sports: ['running'] }))
    expect(form).toMatchObject({ startKm: '12.3', maxKm: '800' })
    expect(gearPayload(form)).toMatchObject({
      payload: { name: 'Pegasus', start_distance_meters: 12_300, max_distance_meters: 800_000, sports: ['running'] },
    })
    expect(gearForm(null)).toMatchObject({ kind: 'shoes', sports: ['running'], maxKm: '700' })
    expect(gearPayload({ ...form, name: ' ' })).toEqual({ error: 'Name is required' })
    expect(gearPayload({ ...form, maxKm: '-3' })).toHaveProperty('error')
  })
})

describe('Strava gear', () => {
  it('reads the gear of each activity and the shoes and bikes', () => {
    const csv = 'Activity ID,Activity Date,Activity Name,Activity Type,Filename,Activity Gear\n1,"Mar 18, 2025, 4:53:59 PM",Run,Run,activities/1.fit.gz,Pegasus\n'
    expect(readActivitiesCsv(csv).get('activities/1.fit.gz')?.gear).toBe('Pegasus')
    const shoes = 'Shoe Name,Shoe Brand,Shoe Model,Shoe Default Sport Types\nPegasus,Nike,Pegasus 40,"Run,Trail Run"\n,Saucony,Endorphin,\n'
    expect(readGearCsv(shoes, 'export/shoes.csv')).toEqual([
      { name: 'Pegasus', kind: 'shoes', brand: 'Nike', model: 'Pegasus 40', sport_types: ['Run', 'Trail Run'] },
      { name: 'Saucony Endorphin', kind: 'shoes', brand: 'Saucony', model: 'Endorphin', sport_types: [] },
    ])
    expect(readGearCsv('Bike Name,Bike Brand,Bike Model\nTarmac,Specialized,SL7\n', 'bikes.csv')[0]).toMatchObject({
      name: 'Tarmac', kind: 'bike',
    })
  })
})
