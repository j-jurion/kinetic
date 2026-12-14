import { useState } from 'react'
import { Text, View } from 'react-native'
import { router } from 'expo-router'
import { analyseSummary } from '@kinetic/shared/training/analyse'
import type { AnalyseFailure } from '@kinetic/shared/training/analyse'
import type { AnalyseProgress } from '@kinetic/shared/training/trainingPage'
import { Icon } from './Icon'
import { useNotify } from './Notify'
import { Button, Card, ErrorNote, T, useColors } from './ui'
import { postStream } from '../lib/api'

/**
 * "Analyse now": computes the metrics that are missing, with live progress.
 *
 * On the Training screen it is a banner that only shows while activities wait (``always`` off);
 * on the Sync screen it is always there, so a new analysis can be started at any time.
 */
export function AnalyseNow({ pending, onDone, always = false }: { pending: number; onDone: () => void; always?: boolean }) {
  const notify = useNotify()
  const c = useColors()
  const [progress, setProgress] = useState<AnalyseProgress | null>(null)
  const [running, setRunning] = useState(false)
  // Stays on screen until closed or the next analysis, so the names can be read
  const [failures, setFailures] = useState<AnalyseFailure[]>([])

  const analyse = async () => {
    setRunning(true)
    setProgress(null)
    setFailures([])
    try {
      await postStream('/training/analyse', {}, (message) => {
        if (message.type === 'progress') {
          setProgress({ done: message.done as number, total: message.total as number, name: (message.name as string) ?? '' })
        } else if (message.type === 'result') {
          const failed = (message.failures as AnalyseFailure[] | undefined) ?? []
          setFailures(failed)
          notify(analyseSummary(message.computed as number, failed), failed.length ? 'warning' : 'success')
        } else if (message.type === 'error') {
          notify(String(message.message), 'error', 8000)
        }
      })
    } catch (error) {
      notify((error as Error).message, 'error', 8000)
    } finally {
      setRunning(false)
      onDone()
    }
  }

  const failureList = failures.length > 0 && (
    <ErrorNote onClose={() => setFailures([])}>
      {failures.length === 1 ? 'This activity could not be analysed:' : 'These activities could not be analysed:'}
      {failures.map((f) => (
        <T key={f.id} style={{ color: c.negative, fontSize: 13 }}>
          {'\n• '}
          {/* Nested text: the name opens the activity */}
          <Text
            accessibilityRole="link"
            onPress={() => router.push(`/activity/${f.id}`)}
            style={{ fontWeight: '700', textDecorationLine: 'underline' }}
          >
            {f.name}
          </Text>
          {`: ${f.reason}`}
        </T>
      ))}
      {'\nDeleting and importing it again may help; otherwise let us know which activity it is.'}
    </ErrorNote>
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
    <Card>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Icon name="insights" color={c.primary} />
        <T style={{ flex: 1 }}>{status}</T>
      </View>
      {running && progress?.total ? (
        <View style={{ height: 4, borderRadius: 2, backgroundColor: c.soft }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.primary, width: `${(progress.done / progress.total) * 100}%` }} />
        </View>
      ) : null}
      <Button title="Analyse now" onPress={analyse} busy={running} />
      {failureList}
    </Card>
  )
}
