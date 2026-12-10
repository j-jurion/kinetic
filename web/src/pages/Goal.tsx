import { useCallback, useEffect, useState } from 'react'
import { Button } from '@mui/material'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ApiError, api } from '../lib/api'
import { goalDayText, goalsLoadError, goalSummary } from '@kinetic/shared/goals/goals'
import type { Campaign, Goal } from '@kinetic/shared/core/types'
import { EmptyCard, LoadFailed } from '../components/fields'
import { CampaignDialog, ConfirmDialog, GoalDialog } from '../components/GoalDialogs'
import { GoalCard } from '../components/goals/GoalCard'
import { PaceBandDialog } from '../components/goals/CampaignExtras'
import { useGoalFriends } from '../lib/goalTools'
import { Icon, SportIcon } from '../components/icons'
import { sportLabel } from '@kinetic/shared/format/format'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import { useLatestRequest } from '../lib/useLatestRequest'
import '../styles/goals.css'

/**
 * A goal: the page of its campaign (which has its A goal in front), or, without a campaign, the
 * goal with the offer to start one: an empty campaign page.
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
  if (goal.campaign_id !== null) return <Navigate to={`/campaigns/${goal.campaign_id}`} replace />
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
  const [editing, setEditing] = useState(false)
  const [starting, setStarting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [paceBand, setPaceBand] = useState(false)
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const friends = useGoalFriends()
  useEffect(() => {
    api.get<Campaign[]>('/campaigns').then(setCampaigns).catch(() => {})
  }, [goal])
  const open = goal.status === 'upcoming' || goal.status === 'awaiting'
  // Only an A goal starts a campaign; a B or C goal joins one
  const main = goal.priority === 'A'

  return (
    <>
      <PageHeader icon="sports_score" back={{ to: '/goals', label: 'Back to goals' }} kicker={`Campaign · ${goal.kind === 'pr' ? 'New best effort' : 'Race'}`} title={goal.name}
        subtitle={
          <span className="row items-center no-wrap gap-1">
            <SportIcon sport={goal.sport} size={18} />
            {[sportLabel(goal.sport), goalSummary(goal)].filter(Boolean).join(' · ')}
          </span>
        }
      >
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
            {!open
              ? 'This goal had no training campaign.'
              : main
                ? `No training campaign towards this goal yet. A campaign plans the weeks up to it: phases, a scheme to train by, suggestions for every week and a projected finish. It ends on ${goalDayText(goal)}.`
                : `A ${goal.priority} goal has no campaign of its own: it joins the campaign of an A goal whose period holds its date. Edit the goal to pick one.`}
          </span>
          {open && !main && (
            <Button variant="outlined" size="small" startIcon={<Icon name="edit" size={18} />} onClick={() => setEditing(true)}>
              Edit goal
            </Button>
          )}
          {open && main && (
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
