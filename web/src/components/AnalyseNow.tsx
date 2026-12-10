import { useState } from 'react'
import { Alert, Button, LinearProgress } from '@mui/material'
import { Link } from 'react-router-dom'
import { analyseSummary } from '@kinetic/shared/training/analyse'
import type { AnalyseFailure } from '@kinetic/shared/training/analyse'
import type { AnalyseProgress } from '@kinetic/shared/training/trainingPage'
import { Icon } from './icons'
import { useNotify } from './Notify'

/**
 * "Analyse now": computes the metrics that are missing, with live progress.
 *
 * On the Training page it is a banner that only shows while activities wait (``always`` off);
 * on the Sync page it is always there, so a new analysis can be started at any time.
 */
export function AnalyseNow({
  pending,
  onDone,
  always = false,
}: {
  pending: number
  onDone: () => void
  always?: boolean
}) {
  const notify = useNotify()
  const [progress, setProgress] = useState<AnalyseProgress | null>(null)
  const [running, setRunning] = useState(false)
  // Stays on screen until closed or the next analysis, so the names can be read
  const [failures, setFailures] = useState<AnalyseFailure[]>([])

  const analyse = async () => {
    setRunning(true)
    setProgress(null)
    setFailures([])
    try {
      const response = await fetch('/api/training/analyse', { method: 'POST', credentials: 'same-origin' })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        throw new Error(typeof data.detail === 'string' ? data.detail : 'Analysing failed')
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.trim()) continue
          const message = JSON.parse(line)
          if (message.type === 'progress') {
            setProgress({ done: message.done, total: message.total, name: message.name ?? '' })
          } else if (message.type === 'result') {
            const failed: AnalyseFailure[] = message.failures ?? []
            setFailures(failed)
            notify(analyseSummary(message.computed, failed), failed.length ? 'warning' : 'success')
          } else if (message.type === 'error') {
            notify(message.message, 'error', 8000)
          }
        }
      }
    } catch (error) {
      notify((error as Error).message, 'error', 8000)
    } finally {
      setRunning(false)
      onDone()
    }
  }

  const failureList = failures.length > 0 && (
    <Alert severity="warning" variant="outlined" className="w-full" onClose={() => setFailures([])}>
      {failures.length === 1 ? 'This activity could not be analysed:' : 'These activities could not be analysed:'}
      <ul className="q-my-xs" style={{ paddingLeft: 20 }}>
        {failures.map((f) => (
          <li key={f.id}>
            <Link to={`/activity/${f.id}`}>{f.name}</Link>: {f.reason}
          </li>
        ))}
      </ul>
      Deleting and importing it again may help; otherwise let us know which activity it is.
    </Alert>
  )

  if (!always && !pending && !running) return failureList || null
  const status = running
    ? progress
      ? `Analysing ${progress.done} of ${progress.total}${progress.name ? ` · ${progress.name}` : ''}`
      : 'Starting analysis…'
    : pending
      ? `${pending} ${pending === 1 ? 'activity is' : 'activities are'} not analysed yet, so some charts are incomplete.`
      : 'Every activity is analysed.'
  return (
    <div className="card w-full q-pa-md gap-2">
      <div className="row items-center justify-between w-full no-wrap gap-3">
        <div className="row items-center no-wrap gap-2">
          <Icon name="insights" className="text-primary" />
          <span>{status}</span>
        </div>
        <Button variant="contained" size="small" disabled={running} onClick={analyse}>
          Analyse now
        </Button>
      </div>
      {running && (
        <LinearProgress
          className="w-full"
          variant={progress?.total ? 'determinate' : 'indeterminate'}
          value={progress?.total ? (progress.done / progress.total) * 100 : 0}
        />
      )}
      {failureList}
    </div>
  )
}
