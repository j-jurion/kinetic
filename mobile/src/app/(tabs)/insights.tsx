import { NAV_ITEMS, NAV_SECTIONS } from '@kinetic/shared/core/navigation'
import { NavList } from '../../components/NavList'
import { PageHeader, Screen } from '../../components/ui'

const insights = NAV_SECTIONS.find(([section]) => section === 'Insights')?.[1] ?? []
const races = NAV_ITEMS.filter(([, , path]) => path === '/races')
const plan = NAV_SECTIONS.find(([section]) => section === 'Plan')?.[1] ?? []

/** The Plan pages (Goals, Pace calculator) and the Insights pages of the web navigation, plus Races. The next goal and this week's sessions are on the Dashboard. */
export default function InsightsScreen() {
  return (
    <Screen>
      <PageHeader kicker="Insights" title="Your training" subtitle="Goals, volume, fitness, records and races." />
      <NavList items={plan} />
      <NavList items={[...insights, ...races]} />
    </Screen>
  )
}
