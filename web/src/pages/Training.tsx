import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { formBand } from '@kinetic/shared/training/training'
import type { FormBand, Range } from '@kinetic/shared/training/training'
import { TRAINING_CAPTIONS, signed, thresholdText, trainingView } from '@kinetic/shared/training/trainingPage'
import type { ZoneMode } from '@kinetic/shared/training/trainingPage'
import type { Campaign, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { withCampaignBands } from '@kinetic/shared/charts/campaigns'
import { useLatestRequest } from '../lib/useLatestRequest'
import { ChartCard, Toggle } from '../components/ChartCard'
import { Stat } from '../components/fields'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { AnalyseNow } from '../components/AnalyseNow'
import { Plot } from '../components/Plot'
import { zonesChart } from '@kinetic/shared/charts/training'
import type { Chart } from '@kinetic/shared/charts/training'
import { PageLoading } from '../components/PageLoading'
import { StickyFilters } from '../components/StickyFilters'

const FORM_CLASS: Record<FormBand, string> = {
  Fresh: 'text-positive',
  Neutral: 'text-grey-7',
  Productive: 'text-primary',
  Overreaching: 'text-negative',
}

function ChartPlot({ chart, height = 340 }: { chart: Chart; height?: number }) {
  return <Plot data={chart[0]} layout={chart[1]} style={{ height }} />
}

export function TrainingPage() {
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [range, setRange] = useState<Range>('12m')
  const [zoneMode, setZoneMode] = useState<ZoneMode>('hours')
  const latest = useLatestRequest()

  const load = useCallback(() => latest(api.get<TrainingOverview>('/training'), setOverview), [latest])
  useEffect(load, [load])

  // Campaigns are drawn behind the charts; without them (or on a server without goals) the charts stay as they are
  const [plan, setPlan] = useState<{ goals: Goal[]; campaigns: Campaign[] }>({ goals: [], campaigns: [] })
  useEffect(() => {
    Promise.all([api.get<Goal[]>('/goals'), api.get<Campaign[]>('/campaigns')])
      .then(([goals, campaigns]) => setPlan({ goals, campaigns }))
      .catch(() => undefined)
  }, [])

  const view = useMemo(() => {
    if (!overview) return null
    const base = trainingView(overview, range)
    return {
      ...base,
      fitness: withCampaignBands(base.fitness, plan.campaigns, plan.goals),
      weeklyLoad: withCampaignBands(base.weeklyLoad, plan.campaigns, plan.goals, { labels: false }),
    }
  }, [overview, range, plan])

  // Charts behind a toggle are rebuilt on their own, without redoing the whole page
  const zones = useMemo(() => view && zonesChart(view.zoneWeeks, zoneMode), [view, zoneMode])

  if (!overview || !view) return <PageLoading />
  const thresholds = thresholdText(overview.thresholds)
  const band = view.now ? formBand(view.now.tsb) : null
  const { split } = view
  const rangeToggle = (
    <Toggle<Range>
      label="Range"
      value={range}
      onChange={setRange}
      options={[
        ['3m', '3 months'],
        ['12m', '12 months'],
        ['all', 'All'],
      ]}
    />
  )

  return (
    <>
      <PageHeader icon="monitor_heart" kicker="Insights" title="Training" subtitle="Fitness, fatigue and form, and how you spread your effort.">
        {rangeToggle}
      </PageHeader>
      <StickyFilters icon="monitor_heart" title="Training">
        {rangeToggle}
      </StickyFilters>

      <AnalyseNow pending={overview.pending} onDone={load} />

      {/* ── Fitness & form ── */}
      <SectionHeading icon="trending_up">Fitness &amp; form</SectionHeading>
      <ChartCard
        caption={
          <>
            {TRAINING_CAPTIONS.fitness}
            {thresholds && ` ${thresholds}`}
            {plan.campaigns.length > 0 && ' Shaded periods are your campaigns; dotted lines are race goals.'}
          </>
        }
      >
        {view.now && band && (
          <div className="stat-grid q-mb-sm">
            <Stat label="Fitness" value={Math.round(view.now.ctl)} valueClass="text-primary" />
            <Stat label="Fatigue" value={Math.round(view.now.atl)} valueClass="text-grey-7" />
            <Stat
              label={`Form · ${band}`}
              value={signed(view.now.tsb)}
              valueClass={FORM_CLASS[band]}
            />
          </div>
        )}
        <ChartPlot chart={view.fitness} height={420} />
      </ChartCard>

      <div className="w-full graphs-grid">
        <ChartCard
          caption={TRAINING_CAPTIONS.weeklyLoad}
        >
          <ChartPlot chart={view.weeklyLoad} />
        </ChartCard>
        <ChartCard
          controls={
            <Toggle<ZoneMode>
              label="Unit"
              value={zoneMode}
              onChange={setZoneMode}
              options={[
                ['hours', 'Hours'],
                ['pct', '% share'],
              ]}
            />
          }
          caption={
            split.totalSeconds > 0 ? (
              <>
                Easy (Z1–Z2) <b>{Math.round(split.easy)}%</b> · moderate (Z3) <b>{Math.round(split.moderate)}%</b> ·
                hard (Z4–Z5) <b>{Math.round(split.hard)}%</b>. The 80/20 guideline is about 80% easy and 20% moderate
                or hard{split.easy >= 75 ? ' — you are close to it.' : ' — more easy time would match it better.'}
              </>
            ) : undefined
          }
        >
          {zones && <ChartPlot chart={zones} />}
        </ChartCard>
      </div>

      <SectionHeading icon="donut_large">Discipline balance</SectionHeading>
      <div className="w-full graphs-grid">
        <ChartCard caption={TRAINING_CAPTIONS.balance}>
          <ChartPlot chart={view.balance} />
        </ChartCard>
        <ChartCard>
          <ChartPlot chart={view.donut} />
        </ChartCard>
      </div>

      {/* ── Consistency ── */}
      <SectionHeading icon="calendar_month">Consistency</SectionHeading>
      <ChartCard caption={TRAINING_CAPTIONS.calendar}>
        <div className="stat-grid q-mb-sm">
          <Stat label="Current streak (days)" value={view.streaks.current} />
          <Stat label="Longest streak (days)" value={view.streaks.longest} />
          <Stat label="Weekly streak (weeks)" value={view.streaks.weekly} />
          <Stat label="Active days in range" value={view.streaks.active} />
        </div>
        <ChartPlot chart={view.calendar} height={240} />
      </ChartCard>

      {/* ── Decoupling ── */}
      <SectionHeading icon="favorite">Endurance</SectionHeading>
      <ChartCard caption={TRAINING_CAPTIONS.decoupling}>
        <ChartPlot chart={view.decoupling} />
      </ChartCard>
    </>
  )
}
