// A goal: the screen of its campaign (which has its A goal in front), or, without a campaign, the
// goal with the offer to start one: an empty campaign screen.

import { useState } from 'react'
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router'
import { sportLabel } from '@kinetic/shared/format/format'
import { goalDayText, goalsLoadError, goalSummary } from '@kinetic/shared/goals/goals'
import type { Campaign, Goal } from '@kinetic/shared/core/types'
import { useNotify } from '../../components/Notify'
import { GoalCard } from '../../components/goals/GoalCard'
import { CampaignSheet, GoalSheet, confirmRemove } from '../../components/goals/GoalSheets'
import { PaceBandSheet } from '../../components/goals/CampaignExtras'
import { Button, Empty, Loading, PageHeader, Screen, SectionHeading } from '../../components/ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'
import { useGoalFriends } from '../../lib/goalFriends'

export default function GoalScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { data: goal, error, reload } = useApi<Goal>(`/goals/${id}`)

  if (error && !goal) {
    return (
      <Screen onRefresh={reload}>
        <Empty icon="flag">
          {error.message === 'Goal not found' ? 'This goal does not exist (any more).' : goalsLoadError(error as Error & { status?: number })}
        </Empty>
      </Screen>
    )
  }
  if (!goal || goal.id !== Number(id)) return <Loading />
  if (goal.campaign_id !== null) return <Redirect href={`/campaigns/${goal.campaign_id}`} />
  return <GoalWithoutCampaign goal={goal} onChanged={reload} />
}

/** A goal with no campaign yet: the goal, and the offer to start one towards it. */
function GoalWithoutCampaign({ goal, onChanged }: { goal: Goal; onChanged: () => void }) {
  const notify = useNotify()
  const [editing, setEditing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [paceBand, setPaceBand] = useState(false)
  const friends = useGoalFriends()
  const campaigns = useApi<Campaign[]>('/campaigns')
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'
  // Only an A goal starts a campaign; a B or C goal joins one
  const main = goal.priority === 'A'
  const remove = () =>
    confirmRemove(`Delete '${goal.name}'?`, 'Its race stays marked as a race.', async () => {
      try {
        await api.delete(`/goals/${goal.id}`)
        router.back()
      } catch (e) {
        notify(`Failed to delete: ${(e as Error).message}`, 'error')
      }
    })

  return (
    <Screen onRefresh={onChanged}>
      <Stack.Screen options={{ title: 'Campaign' }} />
      <PageHeader kicker={`Campaign · ${goal.kind === 'pr' ? 'New best effort' : 'Race'}`} title={goal.name} subtitle={[sportLabel(goal.sport), goalSummary(goal)].filter(Boolean).join(' · ')} />
      <GoalCard
        goal={goal}
        onEdit={() => setEditing(true)}
        onDelete={remove}
        onPaceBand={() => setPaceBand(true)}
        friends={friends.get(goal.id)}
      />
      <SectionHeading icon="route" title="Campaign" />
      <Empty icon="route">
        {!open
          ? 'This goal had no training campaign.'
          : main
            ? `No training campaign towards this goal yet. A campaign plans the weeks up to it: phases, a scheme to train by, suggestions for every week and a projected finish. It ends on ${goalDayText(goal)}.`
            : `A ${goal.priority} goal has no campaign of its own: it joins the campaign of an A goal whose period holds its date. Edit the goal to pick one.`}
      </Empty>
      {open && main && <Button title="Start a campaign" icon="route" onPress={() => setStarting(true)} />}
      {open && !main && <Button title="Edit goal" icon="edit" variant="text" onPress={() => setEditing(true)} />}

      <GoalSheet
        visible={editing}
        goal={goal}
        campaigns={campaigns.data ?? []}
        onClose={() => setEditing(false)}
        onSaved={() => {
          notify('Goal saved', 'success')
          onChanged()
        }}
      />
      <CampaignSheet
        visible={starting}
        campaign={null}
        goal={goal}
        onClose={() => setStarting(false)}
        onSaved={(saved) => {
          notify(`Campaign started: ${saved.name}`, 'success')
          onChanged()
        }}
      />
      <PaceBandSheet goal={paceBand ? goal : null} onClose={() => setPaceBand(false)} />
    </Screen>
  )
}
