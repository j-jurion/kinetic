import { useMemo, useState } from 'react'
import { nextGoals } from '@kinetic/shared/goals'
import { canPredict, effortSport, predictToday, predictionSummary } from '@kinetic/shared/campaignTools'
import { NAV_ITEMS, NAV_SECTIONS } from '@kinetic/shared/navigation'
import type { BestEffortRow, Campaign, Goal, TrainingOverview } from '@kinetic/shared/types'
import { NavList } from '../../components/NavList'
import { NextGoalCard } from '../../components/goals/PlanHooks'
import { InsightsWeek } from '../../components/goals/SuggestedWeek'
import { PageHeader, Screen, SectionHeading } from '../../components/ui'
import { useApi } from '../../lib/useApi'

const insights = NAV_SECTIONS.find(([section]) => section === 'Insights')?.[1] ?? []
const races = NAV_ITEMS.filter(([, , path]) => path === '/races')
const plan = NAV_SECTIONS.find(([section]) => section === 'Plan')?.[1] ?? []

/** The next goal, this week's suggested sessions, the Plan pages (Goals) and the Insights pages of the web navigation, plus Races. */
export default function InsightsScreen() {
  // Goals are extra: a server without them (or a failed request) leaves the card out
  const goals = useApi<Goal[]>('/goals')
  const campaigns = useApi<Campaign[]>('/campaigns')
  const next = useMemo(() => (goals.data ? nextGoals(goals.data) : null), [goals.data])
  const main = next?.main ?? null
  const efforts = useApi<BestEffortRow[]>(main && canPredict(main) ? `/best-efforts?sport=${encodeURIComponent(effortSport(main.sport))}` : null)
  const training = useApi<TrainingOverview>(main && canPredict(main) ? '/training' : null)
  const predicted = useMemo(
    () => (main && efforts.data && training.data ? predictToday(main, efforts.data, new Date(), training.data.activities) : null),
    [main, efforts.data, training.data],
  )
  // Pull to refresh remounts the week, which loads its own data
  const [version, setVersion] = useState(0)
  const reload = () => {
    setVersion((v) => v + 1)
    goals.reload()
    campaigns.reload()
    efforts.reload()
    training.reload()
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
            prediction={predicted ? predictionSummary(next.main, predicted) : null}
          />
        </>
      )}
      {campaigns.data && <InsightsWeek key={version} campaigns={campaigns.data} next={main} />}
      <NavList items={plan} />
      <NavList items={[...insights, ...races]} />
    </Screen>
  )
}
