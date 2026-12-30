import { CircularProgress } from '@mui/material'
import type { UploadItem } from '../lib/backgroundJobs'
import { Icon } from './icons'

/** One line per uploaded activity file, with how it went. */
export function UploadList({ items }: { items: UploadItem[] }) {
  return (
    <>
      {items.map((item) => (
        <div key={item.key} className="row items-center no-wrap gap-2 text-body2" style={{ padding: '2px 4px' }}>
          {item.status === 'uploading' ? (
            <CircularProgress size={14} />
          ) : item.status === 'queued' ? (
            <Icon name="schedule" size={16} className="text-grey-6" />
          ) : item.status === 'skipped' ? (
            <Icon name="do_not_disturb_on" size={16} className="text-grey-6" />
          ) : (
            <Icon
              name={item.status === 'done' ? 'check_circle' : 'error'}
              size={16}
              className={item.status === 'done' ? 'text-positive' : 'text-negative'}
            />
          )}
          <span className="ellipsis flex-1">{item.name}</span>
          {item.merged && <span className="text-caption text-grey-6">Merged into one ride</span>}
          {item.error && (
            <span className={`text-caption ellipsis ${item.status === 'skipped' ? 'text-grey-6' : 'text-negative'}`}>
              {item.error}
            </span>
          )}
        </div>
      ))}
    </>
  )
}
