// Tells a Strava bulk export zip from an Apple Health export zip by the files inside, so one
// upload button can take either.
import { exportKindOf } from '@kinetic/shared/imports/stravaImport'
import { listZip } from './zip'

export type ExportKind = 'strava' | 'apple' | null

export async function exportKind(zip: Blob): Promise<ExportKind> {
  return exportKindOf((await listZip(zip)).map((e) => e.name))
}
