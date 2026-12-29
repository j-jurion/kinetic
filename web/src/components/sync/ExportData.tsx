import { Button } from '@mui/material'
import { Icon } from '../icons'
import { useNotify } from '../Notify'

/**
 * "Export all data": downloads everything the account stored as one zip. A plain link, so the
 * browser saves the zip as it arrives instead of holding all recordings in memory.
 */
export function ExportData() {
  const notify = useNotify()
  return (
    <div className="card w-full q-pa-md">
      <div className="row items-center justify-between w-full no-wrap gap-3">
        <span className="flex-1 min-w-0">
          Download a zip with your original activity files, and your activities, race results, goals, campaigns and
          friends as spreadsheet and data files.
        </span>
        <Button
          component="a"
          href="/api/export"
          download
          variant="contained"
          size="small"
          sx={{ flexShrink: 0 }}
          startIcon={<Icon name="download" size={18} />}
          onClick={() => notify('Preparing your export. The download starts in a moment.')}
        >
          Export all data
        </Button>
      </div>
    </div>
  )
}
