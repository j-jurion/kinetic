// The Training page: the same view, charts and captions as the web
// (packages/shared/src/training/trainingPage.ts), in mobile cards.
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { zonesChart } from '@kinetic/shared/charts/training'
import { formBand } from '@kinetic/shared/training/training'
import type { FormBand, Range } from '@kinetic/shared/training/training'
import { TRAINING_CAPTIONS, intensityCaption, signed, thresholdText, trainingView } from '@kinetic/shared/training/trainingPage'
import { analyseSummary } from '@kinetic/shared/training/analyse'
import type { AnalyseFailure } from '@kinetic/shared/training/analyse'
import type { AnalyseProgress, ZoneMode } from '@kinetic/shared/training/trainingPage'
import type { Campaign, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { withCampaignBands } from '@kinetic/shared/charts/campaigns'
import { Icon } from '../components/Icon'
import { useNotify } from '../components/Notify'
import { ChartCard } from '../components/ChartCard'
import { Button, Card, LoadFailed, Loading, PageHeader, Screen, SectionHeading, Stat, StatGrid, T, Toggle, loadErrorText, useColors } from '../components/ui'
import { postStream } from '../lib/api'
import { useApi } from '../lib/useApi'

const FORM_COLORS: Record<FormBand, string> = {
  Fresh: '#16a34a',
  Neutral: '#6b7280',
  Productive: '#f97316',
  Overreaching: '#c10015',
}

/** Banner offering to compute the metrics that are missing, with live progress. */
function AnalyseBanner({ pending, onDone }: { pending: number; onDone: () => void }) {
  const notify = useNotify()
  const c = useColors()
  const [progress, setProgress] = useState<AnalyseProgress | null>(null)
  const [running, setRunning] = useState(false)

  const analyse = async () => {
    setRunning(true)
    setProgress(null)
    try {
      await postStream('/training/analyse', {}, (message) => {
        if (message.type === 'progress') {
          setProgress({ done: message.done as number, total: message.total as number, name: (message.name as string) ?? '' })
        } else if (message.type === 'result') {
          const failed = (message.failures as AnalyseFailure[] | undefined) ?? []
          const summary = analyseSummary(message.computed as number, failed)
          if (!failed.length) notify(summary, 'success')
          else notify(`${summary}: ${failed.map((f) => `${f.name} (${f.reason})`).join('; ')}`, 'warning', 15000)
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

  if (!pending && !running) return null
  return (
    <Card>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Icon name="insights" color={c.primary} />
        <T style={{ flex: 1 }}>
          {running
            ? progress
              ? `Analysing ${progress.done} of ${progress.total}${progress.name ? ` · ${progress.name}` : ''}`
              : 'Starting analysis…'
            : `${pending} ${pending === 1 ? 'activity is' : 'activities are'} not analysed yet, so some charts are incomplete.`}
        </T>
      </View>
      {running && progress?.total ? (
        <View style={{ height: 4, borderRadius: 2, backgroundColor: c.soft }}>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: c.primary, width: `${(progress.done / progress.total) * 100}%` }} />
        </View>
      ) : null}
      <Button title="Analyse now" onPress={analyse} busy={running} />
    </Card>
  )
}

export default function TrainingScreen() {
  const [range, setRange] = useState<Range>('12m')
  const [zoneMode, setZoneMode] = useState<ZoneMode>('hours')
  const { data: overview, error, reload } = useApi<TrainingOverview>('/training')

  // Campaigns are drawn behind the charts; without them (or on a server without goals) the charts stay as they are
  const { data: goals } = useApi<Goal[]>('/goals')
  const { data: campaigns } = useApi<Campaign[]>('/campaigns')
  const view = useMemo(() => {
    if (!overview) return null
    const base = trainingView(overview, range)
    if (!campaigns?.length) return base
    return {
      ...base,
      fitness: withCampaignBands(base.fitness, campaigns, goals ?? []),
      weeklyLoad: withCampaignBands(base.weeklyLoad, campaigns, goals ?? [], { labels: false }),
    }
  }, [overview, range, campaigns, goals])
  const zones = useMemo(() => view && zonesChart(view.zoneWeeks, zoneMode), [view, zoneMode])

  if (error && !overview) return <LoadFailed message={loadErrorText('Your training', error)} onRetry={reload} />
  if (!overview || !view) return <Loading />
  const thresholds = thresholdText(overview.thresholds)
  const band = view.now ? formBand(view.now.tsb) : null

  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Insights" title="Training" subtitle="Fitness, fatigue and form, and how you spread your effort.">
        <Toggle<Range>
          value={range}
          onChange={setRange}
          options={[
            ['3m', '3 months'],
            ['12m', '12 months'],
            ['all', 'All'],
          ]}
        />
      </PageHeader>

      <AnalyseBanner pending={overview.pending} onDone={reload} />

      <SectionHeading icon="trending_up" title="Fitness & form" />
      <ChartCard chart={view.fitness} height={380} caption={`${TRAINING_CAPTIONS.fitness}${thresholds ? ` ${thresholds}` : ''}${campaigns?.length ? ' Shaded periods are your campaigns; dotted lines are race goals.' : ''}`}>
        {view.now && band && (
          <StatGrid>
            <Stat label="Fitness" value={Math.round(view.now.ctl)} color="#f97316" />
            <Stat label="Fatigue" value={Math.round(view.now.atl)} />
            <Stat label={`Form · ${band}`} value={signed(view.now.tsb)} color={FORM_COLORS[band]} />
          </StatGrid>
        )}
      </ChartCard>
      <ChartCard chart={view.weeklyLoad} caption={TRAINING_CAPTIONS.weeklyLoad} />
      <ChartCard
        chart={zones}
        caption={intensityCaption(view.split)}
        controls={
          <Toggle<ZoneMode>
            value={zoneMode}
            onChange={setZoneMode}
            options={[
              ['hours', 'Hours'],
              ['pct', '% share'],
            ]}
          />
        }
      />

      <SectionHeading icon="donut_large" title="Discipline balance" />
      <ChartCard chart={view.balance} caption={TRAINING_CAPTIONS.balance} />
      <ChartCard chart={view.donut} />

      <SectionHeading icon="calendar_month" title="Consistency" />
      <ChartCard chart={view.calendar} height={240} caption={TRAINING_CAPTIONS.calendar}>
        <StatGrid>
          <Stat label="Current streak (days)" value={view.streaks.current} />
          <Stat label="Longest streak (days)" value={view.streaks.longest} />
          <Stat label="Weekly streak (weeks)" value={view.streaks.weekly} />
          <Stat label="Active days in range" value={view.streaks.active} />
        </StatGrid>
      </ChartCard>

      <SectionHeading icon="favorite" title="Endurance" />
      <ChartCard chart={view.decoupling} caption={TRAINING_CAPTIONS.decoupling} />
    </Screen>
  )
}
