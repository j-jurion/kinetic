import { useCallback, useEffect, useState } from 'react'
import { Button, LinearProgress } from '@mui/material'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { formatDate, formatDuration } from '@kinetic/shared/format'
import { campaignPeriod, campaignStateText, goalsLoadError, mainGoal } from '@kinetic/shared/goals'
import type { TimelineRange } from '@kinetic/shared/goals'
import type { Campaign, Goal } from '@kinetic/shared/types'
import { Toggle } from '../components/ChartCard'
import { EmptyCard, LoadFailed } from '../components/fields'
import { CampaignDialog, ConfirmDialog, GoalDialog } from '../components/GoalDialogs'
import { CampaignTimeline } from '../components/goals/CampaignTimeline'
import { GoalCard, GoalIcon } from '../components/goals/GoalCard'
import { PaceBandDialog } from '../components/goals/CampaignExtras'
import { downloadGoalsCalendar, useGoalFriends } from '../lib/goalTools'
import { goalsCalendar } from '@kinetic/shared/campaignTools'
import { Icon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import { useLatestRequest } from '../lib/useLatestRequest'
import '../styles/goals.css'

interface Data {
  goals: Goal[]
  campaigns: Campaign[]
}

function CampaignRow({ campaign }: { campaign: Campaign }) {
  const period = campaignPeriod(campaign)
  const main = mainGoal(campaign.goals)
  return (
    <Link to={main ? `/goals/${main.id}` : `/campaigns/${campaign.id}`} className="card w-full campaign-row card-link hover-shadow">
      <div className="row items-center no-wrap gap-3 w-full">
        {main ? <GoalIcon goal={main} /> : <Icon name="route" className="text-grey-6" />}
        <div className="column gap-0 min-w-0 flex-1">
          <span className="text-weight-bold">{campaign.name}</span>
          <span className="text-caption text-grey-6">
            {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)} · {campaignStateText(period)}
          </span>
        </div>
        <div className="row items-center no-wrap gap-6 text-right activity-metrics">
          <div className="column gap-0 items-end">
            <div className="text-weight-medium">{campaign.activity_count}</div>
            <div className="text-caption text-grey-6">Activities</div>
          </div>
          <div className="column gap-0 items-end">
            <div className="text-weight-medium">{formatDuration(campaign.duration_seconds)}</div>
            <div className="text-caption text-grey-6">Time</div>
          </div>
        </div>
      </div>
      {period.state === 'active' && (
        <LinearProgress variant="determinate" value={period.fraction * 100} className="w-full campaign-progress" />
      )}
    </Link>
  )
}

export function GoalsPage() {
  const notify = useNotify()
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [range, setRange] = useState<TimelineRange>('all')
  const [editingGoal, setEditingGoal] = useState<Goal | null | undefined>(undefined)
  const [campaignFor, setCampaignFor] = useState<Goal | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Goal | null>(null)
  const [paceBand, setPaceBand] = useState<Goal | null>(null)
  const friends = useGoalFriends()
  const latest = useLatestRequest()

  const load = useCallback(() => {
    setError(null)
    latest(
      Promise.all([api.get<Goal[]>('/goals'), api.get<Campaign[]>('/campaigns')]).then(
        ([goals, campaigns]): Data | Error => ({ goals, campaigns }),
        (failure: Error) => failure,
      ),
      (result) => {
        if (result instanceof Error) setError(goalsLoadError(result))
        else setData(result)
      },
    )
  }, [latest])
  useEffect(load, [load])

  if (error && !data) return <LoadFailed message={error} onRetry={load} />
  if (!data) return <PageLoading />
  const { goals, campaigns } = data
  const open = goals.filter((g) => g.status === 'upcoming' || g.status === 'awaiting')
  const past = goals.filter((g) => !open.includes(g)).reverse()
  const current = campaigns.filter((c) => campaignPeriod(c).state !== 'finished')
  const finished = campaigns.filter((c) => campaignPeriod(c).state === 'finished').reverse()

  const remove = async () => {
    if (!deleting) return
    try {
      await api.delete(`/goals/${deleting.id}`)
      setDeleting(null)
      load()
    } catch (error) {
      notify(`Failed to delete: ${(error as Error).message}`, 'error')
    }
  }

  const goalCard = (g: Goal) => (
    <GoalCard
      key={g.id}
      goal={g}
      showCampaign
      link
      onEdit={() => setEditingGoal(g)}
      onDelete={() => setDeleting(g)}
      onStartCampaign={() => setCampaignFor(g)}
      onPaceBand={() => setPaceBand(g)}
      friends={friends.get(g.id)}
    />
  )

  return (
    <>
      <PageHeader
        icon="sports_score"
        kicker="Plan"
        title="Goals"
        subtitle="The races and records you are training for, and the campaigns that get you there."
      >
        {goals.some((g) => g.date) && (
          <Button
            color="inherit"
            startIcon={<Icon name="event" size={18} />}
            onClick={() => downloadGoalsCalendar(goalsCalendar(goals))}
            title="Download your race days and deadlines as a calendar file"
          >
            Add to calendar
          </Button>
        )}
        <Button variant="outlined" startIcon={<Icon name="route" size={18} />} onClick={() => setCampaignFor(null)}>
          New campaign
        </Button>
        <Button variant="contained" startIcon={<Icon name="add" size={18} />} onClick={() => setEditingGoal(null)}>
          New goal
        </Button>
      </PageHeader>

      {goals.length === 0 && campaigns.length === 0 ? (
        <EmptyCard icon="sports_score">
          <div className="column items-center gap-2">
            <span>
              Set a goal — a race in a target time, or a personal record — then start a campaign towards it. Every activity in
              the campaign&apos;s period counts towards it, and the race is linked as soon as it is synced.
            </span>
            <Button variant="contained" size="small" onClick={() => setEditingGoal(null)}>
              Set your first goal
            </Button>
          </div>
        </EmptyCard>
      ) : (
        <>
          <div className="card w-full timeline-card">
            <div className="row items-center justify-between w-full">
              <span className="card-title">Timeline</span>
              <Toggle<TimelineRange>
                label="Timeline range"
                value={range}
                onChange={setRange}
                options={[
                  ['year', 'This year'],
                  ['all', 'All'],
                ]}
              />
            </div>
            <CampaignTimeline campaigns={campaigns} goals={goals} range={range} />
          </div>

          <SectionHeading icon="flag">Up next</SectionHeading>
          {open.length ? (
            <div className="w-full goals-grid">{open.map(goalCard)}</div>
          ) : (
            <EmptyCard icon="flag">No goals ahead. What is next?</EmptyCard>
          )}

          {current.length > 0 && (
            <>
              <SectionHeading icon="route">Campaigns</SectionHeading>
              <div className="column w-full gap-2">
                {current.map((c) => (
                  <CampaignRow key={c.id} campaign={c} />
                ))}
              </div>
            </>
          )}

          {(past.length > 0 || finished.length > 0) && (
            <>
              <SectionHeading icon="history">Behind you</SectionHeading>
              {past.length > 0 && <div className="w-full goals-grid">{past.map(goalCard)}</div>}
              {finished.length > 0 && (
                <div className="column w-full gap-2">
                  {finished.map((c) => (
                    <CampaignRow key={c.id} campaign={c} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}

      <GoalDialog
        open={editingGoal !== undefined}
        goal={editingGoal ?? null}
        campaigns={campaigns}
        onClose={() => setEditingGoal(undefined)}
        onSaved={(saved) => {
          notify(editingGoal ? 'Goal saved' : `Goal set: ${saved.name}`, 'success')
          load()
        }}
      />
      <CampaignDialog
        open={campaignFor !== undefined}
        campaign={null}
        goals={goals}
        goal={campaignFor ?? null}
        onClose={() => setCampaignFor(undefined)}
        onSaved={(saved) => {
          notify(`Campaign started: ${saved.name}`, 'success')
          load()
        }}
      />
      <PaceBandDialog goal={paceBand} onClose={() => setPaceBand(null)} />
      <ConfirmDialog
        title={deleting ? `Delete '${deleting.name}'?` : null}
        text="Its race stays marked as a race, and its campaign stays."
        onClose={() => setDeleting(null)}
        onConfirm={remove}
      />
    </>
  )
}
