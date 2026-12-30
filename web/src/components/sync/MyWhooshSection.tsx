import { useEffect, useRef, useState } from 'react'
import { Button, CircularProgress, FormControlLabel, Switch } from '@mui/material'
import { api } from '../../lib/api'
import { useBackgroundJobs } from '../../lib/backgroundJobs'
import { Icon } from '../icons'
import { useNotify } from '../Notify'
import { UploadList } from '../UploadList'

interface MyWhooshSettings {
  merge: boolean
}

/** MyWhoosh: importing ride files, and whether they are merged with the watch's recording. */
export function MyWhooshSection() {
  const notify = useNotify()
  const [merge, setMerge] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  // The uploads run in the background: they carry on when you leave this page
  const { uploads, uploadFiles, clearUploads } = useBackgroundJobs()
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api
      .get<MyWhooshSettings>('/mywhoosh/settings')
      .then((settings) => setMerge(settings.merge))
      .catch((error: Error) => notify(error.message, 'error'))
  }, [notify])

  const changeMerge = async (value: boolean) => {
    setSaving(true)
    try {
      const saved = await api.put<MyWhooshSettings>('/mywhoosh/settings', { merge: value })
      setMerge(saved.merge)
    } catch (error) {
      notify((error as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const pending = uploads.some((u) => u.status === 'queued' || u.status === 'uploading')

  return (
    <div className="sync-grid">
      <div className="card">
        <div className="card-heading">
          <span className="card-heading-icon">
            <Icon name="upload_file" size={22} />
          </span>
          <div className="column gap-0 flex-1 min-w-0">
            <span className="card-title">Import rides</span>
            <span className="text-caption text-grey-6">
              From the .fit files you download from MyWhoosh.
            </span>
          </div>
        </div>
        <ol className="setup-steps">
          <li>
            On{' '}
            <a href="https://event.mywhoosh.com/user/activities" target="_blank" rel="noreferrer">
              the MyWhoosh website
            </a>
            , open your activities and download the rides you want.
          </li>
          <li>Choose the .fit files here, several at once if you like. Rides already in Kinetic are skipped.</li>
        </ol>
        <input
          ref={input}
          type="file"
          accept=".fit"
          multiple
          hidden
          onChange={(e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (!files.length) return
            clearUploads()
            uploadFiles(files)
          }}
        />
        <Button
          variant="contained"
          startIcon={pending ? <CircularProgress size={16} color="inherit" /> : <Icon name="upload_file" size={18} />}
          onClick={() => input.current?.click()}
          disabled={merge === null || saving}
        >
          Choose ride files
        </Button>
        {uploads.length > 0 && (
          <div className="column w-full gap-1">
            <UploadList items={uploads} />
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-heading">
          <span className="card-heading-icon">
            <Icon name="call_merge" size={22} />
          </span>
          <div className="column gap-0 flex-1 min-w-0">
            <span className="card-title">Merge with Garmin</span>
            <span className="text-caption text-grey-6">
              For rides you record with MyWhoosh and your Garmin watch at the same time.
            </span>
          </div>
        </div>
        <FormControlLabel
          control={
            <Switch
              checked={merge ?? false}
              disabled={merge === null || saving}
              onChange={(e) => void changeMerge(e.target.checked)}
            />
          }
          label="Merge both recordings into one activity"
        />
        <span className="text-caption text-grey-6">
          Works both ways: when you import a MyWhoosh ride, and when a Garmin sync finds the watch&apos;s recording
          of one. Power, cadence, speed and route come from MyWhoosh; heart rate, temperature and training effect
          from your watch. Your notes, friends and own title stay.
        </span>
        <span className="text-caption text-grey-6">
          The merged recording replaces the separate ones in Kinetic. Nothing changes on Garmin Connect or MyWhoosh.
          Activities that are both in Kinetic already are not merged.
        </span>
      </div>
    </div>
  )
}
