import { useCallback, useEffect, useState } from 'react'
import { Button } from '@mui/material'
import { useNavigate, useParams } from 'react-router-dom'
import { ApiError, api } from '../lib/api'
import { goalsLoadError, goalSummary } from '@kinetic/shared/goals'
import type { Campaign, Goal } from '@kinetic/shared/types'
import { EmptyCard, LoadFailed } from '../components/fields'
import { CampaignDialog, ConfirmDialog, GoalDialog } from '../components/GoalDialogs'
import { GoalCard } from '../components/goals/GoalCard'
import { PaceBandDialog } from '../components/goals/CampaignExtras'
import { useGoalFriends } from '../lib/goalTools'
import { Icon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import { useLatestRequest } from '../lib/useLatestRequest'
import { CampaignView } from './Campaign'
import '../styles/goals.css'

/**
 * A goal's page: the goal in front and, below it, the campaign that trains towards it (the
 * campaign's own page), or the offer to start one.
 */
export function GoalPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const notify = useNotify()
  const [goal, setGoal] = useState<Goal | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const latest = useLatestRequest()

  const load = useCallback(() => {
    setError(null)
    latest(
      api.get<Goal>(`/goals/${id}`).then(
        (g): Goal | Error => g,
        (failure: Error) => failure,
      ),
      (result) => {
        if (!(result instanceof Error)) {
          setGoal(result)
          setMissing(false)
        } else if (result instanceof ApiError && result.message === 'Goal not found') setMissing(true)
        else setError(goalsLoadError(result))
      },
    )
  }, [id, latest])
  useEffect(load, [load])

  if (missing) return <EmptyCard icon="flag">This goal does not exist (any more).</EmptyCard>
  if (error && !goal) return <LoadFailed message={error} onRetry={load} />
  if (!goal || goal.id !== Number(id)) return <PageLoading />
  if (goal.campaign_id !== null) return <CampaignView key={goal.campaign_id} id={goal.campaign_id} goalId={goal.id} onChanged={load} />
  return <GoalWithoutCampaign goal={goal} onChanged={load} onDeleted={() => navigate('/goals')} notify={notify} />
}

/** A goal with no campaign yet: the goal, and the offer to start one towards it. */
function GoalWithoutCampaign({
  goal,
  onChanged,
  onDeleted,
  notify,
}: {
  goal: Goal
  onChanged: () => void
  onDeleted: () => void
  notify: ReturnType<typeof useNotify>
}) {
  const [goals, setGoals] = useState<Goal[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [editing, setEditing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [paceBand, setPaceBand] = useState(false)
  const friends = useGoalFriends()
  useEffect(() => {
    api.get<Goal[]>('/goals').then(setGoals).catch(() => {})
    api.get<Campaign[]>('/campaigns').then(setCampaigns).catch(() => {})
  }, [goal])
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'

  return (
    <>
      <PageHeader icon="sports_score" kicker={`Goal · ${goal.kind === 'pr' ? 'Personal record' : 'Race'}`} title={goal.name} subtitle={goalSummary(goal) || undefined}>
        <Button variant="outlined" startIcon={<Icon name="edit" size={18} />} onClick={() => setEditing(true)}>
          Edit goal
        </Button>
      </PageHeader>
      <GoalCard
        goal={goal}
        onEdit={() => setEditing(true)}
        onDelete={() => setDeleting(true)}
        onPaceBand={() => setPaceBand(true)}
        friends={friends.get(goal.id)}
      />

      <SectionHeading icon="route">Campaign</SectionHeading>
      <EmptyCard icon="route">
        <div className="column items-center gap-2">
          <span>
            {open
              ? 'No training campaign towards this goal yet. A campaign plans the weeks up to it: phases, a scheme to train by, suggestions for every week and a projected finish.'
              : 'This goal had no training campaign.'}
          </span>
          {open && (
            <Button variant="contained" size="small" startIcon={<Icon name="route" size={18} />} onClick={() => setStarting(true)}>
              Start a campaign
            </Button>
          )}
        </div>
      </EmptyCard>

      <GoalDialog
        open={editing}
        goal={goal}
        campaigns={campaigns}
        onClose={() => setEditing(false)}
        onSaved={() => {
          notify('Goal saved', 'success')
          onChanged()
        }}
      />
      <CampaignDialog
        open={starting}
        campaign={null}
        goals={goals}
        goal={goal}
        onClose={() => setStarting(false)}
        onSaved={(saved) => {
          notify(`Campaign started: ${saved.name}`, 'success')
          onChanged()
        }}
      />
      <PaceBandDialog goal={paceBand ? goal : null} onClose={() => setPaceBand(false)} />
      <ConfirmDialog
        title={deleting ? `Delete '${goal.name}'?` : null}
        text="Its race stays marked as a race."
        onClose={() => setDeleting(false)}
        onConfirm={async () => {
          setDeleting(false)
          try {
            await api.delete(`/goals/${goal.id}`)
            onDeleted()
          } catch (error) {
            notify(`Failed to delete: ${(error as Error).message}`, 'error')
          }
        }}
      />
    </>
  )
}
