// A goal: the screen of its campaign (which has its A goal in front), or, without a campaign, the
// goal with the offer to start one: an empty campaign screen.

import { useState } from 'react'
import { Redirect, Stack, router, useLocalSearchParams } from 'expo-router'
import { goalsLoadError, goalSummary } from '@kinetic/shared/goals'
import type { Goal } from '@kinetic/shared/types'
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
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'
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
      <PageHeader kicker={`Campaign · ${goal.kind === 'pr' ? 'Personal record' : 'Race'}`} title={goal.name} subtitle={goalSummary(goal) || undefined} />
      <GoalCard
        goal={goal}
        onEdit={() => setEditing(true)}
        onDelete={remove}
        onPaceBand={() => setPaceBand(true)}
        friends={friends.get(goal.id)}
      />
      <SectionHeading icon="route" title="Campaign" />
      <Empty icon="route">
        {open
          ? 'No training campaign towards this goal yet. A campaign plans the weeks up to it: phases, a scheme to train by, suggestions for every week and a projected finish.'
          : 'This goal had no training campaign.'}
      </Empty>
      {open && <Button title="Start a campaign" icon="route" onPress={() => setStarting(true)} />}

      <GoalSheet
        visible={editing}
        goal={goal}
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
