import { useMemo } from 'react'
import { nextGoals } from '@kinetic/shared/goals'
import { canPredict, effortSport, predictToday, predictionText } from '@kinetic/shared/campaignTools'
import { NAV_ITEMS, NAV_SECTIONS } from '@kinetic/shared/navigation'
import type { BestEffortRow, Campaign, Goal } from '@kinetic/shared/types'
import { NavList } from '../../components/NavList'
import { NextGoalCard } from '../../components/goals/PlanHooks'
import { PageHeader, Screen, SectionHeading } from '../../components/ui'
import { useApi } from '../../lib/useApi'

const insights = NAV_SECTIONS.find(([section]) => section === 'Insights')?.[1] ?? []
const races = NAV_ITEMS.filter(([, , path]) => path === '/races')
const plan = NAV_SECTIONS.find(([section]) => section === 'Plan')?.[1] ?? []

/** The next goal, the Plan pages (Goals) and the Insights pages of the web navigation, plus Races. */
export default function InsightsScreen() {
  // Goals are extra: a server without them (or a failed request) leaves the card out
  const goals = useApi<Goal[]>('/goals')
  const campaigns = useApi<Campaign[]>('/campaigns')
  const next = useMemo(() => (goals.data ? nextGoals(goals.data) : null), [goals.data])
  const main = next?.main ?? null
  const efforts = useApi<BestEffortRow[]>(main && canPredict(main) ? `/best-efforts?sport=${encodeURIComponent(effortSport(main.sport))}` : null)
  const predicted = useMemo(() => (main && efforts.data ? predictToday(main, efforts.data) : null), [main, efforts.data])
  const reload = () => {
    goals.reload()
    campaigns.reload()
    efforts.reload()
  }
  return (
    <Screen onRefresh={reload}>
      <PageHeader kicker="Insights" title="Your training" subtitle="Goals, volume, fitness, records and races." />
      {next?.main && campaigns.data && (
        <>
          <SectionHeading icon="sports_score" title="Next goal" />
          <NextGoalCard
            goal={next.main}
            sooner={next.sooner}
            campaigns={campaigns.data}
            prediction={predicted !== null ? predictionText(next.main, predicted) : null}
          />
        </>
      )}
      <NavList items={plan} />
      <NavList items={[...insights, ...races]} />
    </Screen>
  )
}
