// Tells a Strava bulk export zip from an Apple Health export zip by the files inside, so one
// upload button can take either.
import { isActivitiesCsv, isActivityFile } from '@kinetic/shared/stravaImport'
import { listZip } from './zip'

export type ExportKind = 'strava' | 'apple' | null

export async function exportKind(zip: Blob): Promise<ExportKind> {
  const names = (await listZip(zip)).map((e) => e.name).filter((n) => !n.startsWith('__MACOSX'))
  // Strava: activities.csv next to an activities/ folder
  if (names.some(isActivitiesCsv)) return 'strava'
  // Apple Health: export.xml (its name is localised) beside export_cda.xml, or the
  // apple_health_export folder; its workout-routes/*.gpx must not make it look like Strava
  if (names.some((n) => /(^|\/)apple_health_export\//i.test(n) || /(^|\/)[^/]*cda[^/]*\.xml$/i.test(n))) return 'apple'
  if (names.some((n) => /^([^/]+\/)?[^/]+\.xml$/i.test(n))) return 'apple'
  // A zip of loose activity files imports like a Strava export without its CSV
  if (names.some(isActivityFile)) return 'strava'
  return null
}
