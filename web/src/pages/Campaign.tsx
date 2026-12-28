import { ActivityBadges } from '../components/ActivityBadges'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, IconButton, LinearProgress, Tooltip } from '@mui/material'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ApiError, api } from '../lib/api'
import { activitySport, formatDate, formatDistance, formatDuration, sportLabel } from '@kinetic/shared/format/format'
import { campaignPeriod, campaignStateText, campaignWeeks, daysUntil, goalsLoadError, goalSummary, mainGoal } from '@kinetic/shared/goals/goals'
import type { CampaignWeek } from '@kinetic/shared/goals/goals'
import { activitiesByDay, addDays, fitnessSeries, formBand, startOfDay } from '@kinetic/shared/training/training'
import { campaignVolumeChart, withPhaseBands } from '@kinetic/shared/charts/campaigns'
import { campaignPhases, canPredict, phaseOn, tuneUpRaces } from '@kinetic/shared/goals/campaignTools'
import type { CampaignPhase } from '@kinetic/shared/goals/campaignTools'
import { fitnessChart } from '@kinetic/shared/charts/training'
import { parseDate } from '@kinetic/shared/format/format'
import type { Campaign, CampaignActivity, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { ChartCard } from '../components/ChartCard'
import { EmptyCard, LoadFailed, Stat } from '../components/fields'
import { CampaignDialog, ConfirmDialog, GoalDialog, LinkGoalDialog } from '../components/GoalDialogs'
import { GoalCard } from '../components/goals/GoalCard'
import { SuggestedWeekSection } from '../components/goals/SuggestedWeek'
import { SchemesSection } from '../components/goals/Schemes'
import { CompareCampaigns, PaceBandDialog, PhaseProgress, PredictionCard, TuneUpRaces } from '../components/goals/CampaignExtras'
import { useGoalFriends } from '../lib/goalTools'
import { Icon, SportIcon } from '../components/icons'
import { useNotify } from '../components/Notify'
import { PageHeader, SectionHeading } from '../components/PageHeader'
import { PageLoading } from '../components/PageLoading'
import { Plot } from '../components/Plot'
import { useLatestRequest } from '../lib/useLatestRequest'
import '../styles/goals.css'

/** Days around a race goal's date in which its race may be picked by hand. */
const PICK_DAYS = 3

/** The campaign's activities by week, newest first, each with a button to take it out or put it back. */
function ActivityWeeks({
  weeks,
  activities,
  onToggle,
}: {
  weeks: CampaignWeek[]
  activities: CampaignActivity[]
  onToggle: (a: CampaignActivity) => void
}) {
  const byWeek = weeks
    .map((w) => ({
      week: w,
      items: activities.filter((a) => {
        const d = parseDate(a.date)
        return d && d >= w.start && d < addDays(w.start, 7)
      }),
    }))
    .filter((w) => w.items.length)
    .reverse()
  if (!byWeek.length) return <EmptyCard icon="directions_run">No activities in this campaign yet.</EmptyCard>
  return (
    <div className="column w-full gap-3">
      {byWeek.map(({ week, items }) => (
        <div key={week.number} className="card w-full campaign-week">
          <div className="row items-center justify-between w-full">
            <span className="card-label">
              Week {week.number} · {formatDate(week.start)} – {formatDate(addDays(week.start, 6))}
            </span>
            <span className="text-caption text-grey-6">
              {week.count} {week.count === 1 ? 'activity' : 'activities'} · {formatDuration(week.seconds)}
            </span>
          </div>
          {[...items].reverse().map((a) => (
            <div key={a.id} className={`row items-center no-wrap gap-3 w-full campaign-activity ${a.excluded ? 'campaign-activity--excluded' : ''}`}>
              <SportIcon sport={activitySport(a)} size={22} />
              <Link to={`/activity/${a.id}`} className="column gap-0 min-w-0 flex-1 card-link">
                <span className="row items-center no-wrap gap-1 min-w-0">
                  <span className="text-weight-medium ellipsis">{a.name}</span>
                  <ActivityBadges badges={a.badges} />
                </span>
                <span className="text-caption text-grey-6">
                  {formatDate(a.date)}
                  {a.kind === 'race' ? ' · Race' : ''}
                  {a.excluded ? ' · Not counted' : ''}
                </span>
              </Link>
              <span className="text-caption text-grey-6 text-right campaign-activity-numbers">
                {a.distance_meters ? `${formatDistance(a.distance_meters, a.sport)} · ` : ''}
                {formatDuration(a.duration_seconds)}
              </span>
              <Tooltip title={a.excluded ? 'Count it in this campaign again' : 'Leave it out of this campaign'}>
                <IconButton size="small" onClick={() => onToggle(a)} aria-label={a.excluded ? `Count ${a.name}` : `Leave out ${a.name}`}>
                  <Icon name={a.excluded ? 'add_circle_outline' : 'remove_circle_outline'} size={18} />
                </IconButton>
              </Tooltip>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Fitness and form over the campaign, from the training overview (loaded on its own). */
function CampaignFitness({ campaign, phases }: { campaign: Campaign; phases: CampaignPhase[] }) {
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  useEffect(() => {
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [])
  const view = useMemo(() => {
    if (!overview) return null
    const start = startOfDay(parseDate(campaign.start_date)!)
    const end = addDays(startOfDay(parseDate(campaign.end_date)!), 1)
    const days = fitnessSeries(overview.activities).filter((d) => d.date >= start && d.date < end)
    if (!days.length) return null
    return {
      first: days[0],
      last: days[days.length - 1],
      chart: withPhaseBands(fitnessChart(days, activitiesByDay(overview.activities)), phases, { labels: false }),
    }
  }, [overview, campaign.start_date, campaign.end_date, phases])
  if (!view) return null
  const band = formBand(view.last.tsb)
  return (
    <ChartCard caption="Fitness is your 6-week training load, fatigue your last week's; form is the difference. A rising fitness line is the campaign working; aim to be fresh on race day.">
      <div className="stat-grid q-mb-sm">
        <Stat label="Fitness at the start" value={Math.round(view.first.ctl)} />
        <Stat label="Fitness now" value={Math.round(view.last.ctl)} valueClass="text-primary" />
        <Stat label={`Form · ${band}`} value={`${view.last.tsb >= 0 ? '+' : ''}${Math.round(view.last.tsb)}`} />
      </div>
      <Plot data={view.chart[0]} layout={view.chart[1]} style={{ height: 380 }} />
    </ChartCard>
  )
}

/**
 * A campaign's page: the A goal it trains for in front, the campaign below it, and its B and C
 * goals further down.
 */
export function CampaignPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const notify = useNotify()
  const [campaign, setCampaign] = useState<CampaignDetail | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [goals, setGoals] = useState<Goal[]>([])
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [editing, setEditing] = useState(false)
  const [editingGoal, setEditingGoal] = useState<Goal | null | undefined>(undefined)
  const [deletingGoal, setDeletingGoal] = useState<Goal | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [paceBand, setPaceBand] = useState<Goal | null>(null)
  const [linking, setLinking] = useState(false)
  const friends = useGoalFriends()
  const latest = useLatestRequest()

  const load = useCallback(() => {
    setError(null)
    latest(
      api.get<CampaignDetail>(`/campaigns/${id}`).then(
        (detail): CampaignDetail | Error => detail,
        (failure: Error) => failure,
      ),
      (result) => {
        if (!(result instanceof Error)) setCampaign(result)
        // The campaign's own 404 says so; any other 404 is a server without campaigns
        else if (result instanceof ApiError && result.message === 'Campaign not found') setMissing(true)
        else setError(goalsLoadError(result))
      },
    )
    api.get<Goal[]>('/goals').then(setGoals).catch(() => {})
    api.get<Campaign[]>('/campaigns').then(setCampaigns).catch(() => {})
  }, [id, latest])
  const reload = load
  useEffect(load, [load])

  const weeks = useMemo(() => (campaign ? campaignWeeks(campaign, campaign.activities) : []), [campaign])
  const phases = useMemo(() => (campaign ? campaignPhases(campaign, mainGoal(campaign.goals)) : []), [campaign])
  const volume = useMemo(() => withPhaseBands(campaignVolumeChart(weeks), phases), [weeks, phases])

  if (missing) return <EmptyCard icon="route">This campaign does not exist (any more).</EmptyCard>
  if (error && !campaign) return <LoadFailed message={error} onRetry={load} />
  if (!campaign) return <PageLoading />
  const main = mainGoal(campaign.goals)
  // Every campaign has its A goal; one without any goal (made before that) can only go
  if (!main) {
    return (
      <EmptyCard icon="route">
        <div className="column items-center gap-2">
          <span>{campaign.name} has no goal: every campaign trains for one.</span>
          <Button color="error" variant="outlined" size="small" onClick={() => api.delete(`/campaigns/${campaign.id}`).then(() => navigate('/goals'))}>
            Delete it
          </Button>
        </div>
      </EmptyCard>
    )
  }
  const focus = main
  const others = campaign.goals.filter((g) => g.id !== focus.id)

  const period = campaignPeriod(campaign)
  const counted = campaign.activities.filter((a) => !a.excluded)
  const weeksSoFar = Math.max(1, Math.min(period.totalWeeks, Math.ceil(Math.max(1, period.elapsedDays) / 7)))

  const run = async (action: Promise<unknown>, failed: string) => {
    try {
      await action
      reload()
    } catch (error) {
      notify(`${failed}: ${(error as Error).message}`, 'error')
    }
  }
  const toggle = (a: CampaignActivity) =>
    run(
      a.excluded
        ? api.delete(`/campaigns/${campaign.id}/exclusions/${a.id}`)
        : api.put(`/campaigns/${campaign.id}/exclusions/${a.id}`),
      'Failed to change the campaign',
    )
  const raceChoices = (g: Goal) =>
    g.date
      ? campaign.activities.filter((a) => {
          const d = parseDate(a.date)
          return d && Math.abs(daysUntil(g.date!, d)) <= PICK_DAYS
        })
      : []
  const removeCampaign = async () => {
    try {
      await api.delete(`/campaigns/${campaign.id}`)
      // The goal stays, without a campaign
      navigate(`/goals/${focus.id}`, { replace: true })
    } catch (error) {
      notify(`Failed to delete: ${(error as Error).message}`, 'error')
    }
  }

  const phase = period.state === 'active' ? phaseOn(phases) : null
  const tuneUps = tuneUpRaces(campaign.activities, campaign.goals)

  const goalCard = (g: Goal) => (
    <GoalCard
      key={g.id}
      goal={g}
      onUnlink={g.id !== focus.id ? () => run(api.patch(`/goals/${g.id}`, { campaign_id: null }), 'Failed to take the goal out') : undefined}
      onEdit={() => setEditingGoal(g)}
      onDelete={() => setDeletingGoal(g)}
      raceChoices={raceChoices(g)}
      onLinkRace={(activityId) => run(api.put(`/goals/${g.id}/activity`, { activity_id: activityId }), 'Failed to link the race')}
      onUnlinkRace={() => run(api.delete(`/goals/${g.id}/activity`), 'Failed to unlink the race')}
      onPaceBand={() => setPaceBand(g)}
      friends={friends.get(g.id)}
    />
  )
  const campaignActions = (
    <>
      <Button variant="outlined" startIcon={<Icon name="edit" size={18} />} onClick={() => setEditing(true)} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
        Edit campaign
      </Button>
      <Tooltip title="Delete campaign">
        <IconButton onClick={() => setDeleting(true)} aria-label="Delete campaign">
          <Icon name="delete_outline" />
        </IconButton>
      </Tooltip>
    </>
  )

  return (
    <>
        <PageHeader
          icon="sports_score"
          back={{ to: '/goals', label: 'Back to goals' }}
          kicker={`Campaign · ${focus.kind === 'pr' ? 'New best effort' : 'Race'} · A goal`}
          title={focus.name}
          subtitle={
            <span className="row items-center no-wrap gap-1">
              <SportIcon sport={focus.sport} size={18} />
              {[sportLabel(focus.sport), goalSummary(focus)].filter(Boolean).join(' · ')}
            </span>
          }
        >
          <Button variant="outlined" startIcon={<Icon name="edit" size={18} />} onClick={() => setEditingGoal(focus)}>
            Edit goal
          </Button>
        </PageHeader>
        {goalCard(focus)}
        <SectionHeading icon="route">
          Campaign · {campaignStateText(period)}
          {phase ? ` · ${phase.name}` : ''}
        </SectionHeading>
        <div className="row items-center justify-end no-wrap gap-2 w-full">
          <span className="row items-center no-wrap gap-1">{campaignActions}</span>
        </div>

      <div className="card w-full campaign-progress-card">
        <div className="row items-center justify-between w-full">
          <span className="card-label">{campaignStateText(period)}</span>
          <span className="text-caption text-grey-6">
            {period.state === 'active'
              ? `${period.daysLeft} ${period.daysLeft === 1 ? 'day' : 'days'} to go`
              : period.state === 'upcoming'
                ? `${period.totalWeeks} weeks`
                : `${period.totalWeeks} weeks done`}
          </span>
        </div>
        {phases.length ? (
          <PhaseProgress phases={phases} totalWeeks={period.totalWeeks} />
        ) : (
          <LinearProgress variant="determinate" value={period.fraction * 100} className="w-full campaign-progress" />
        )}
        <div className="stat-grid">
          <Stat label="Activities" value={campaign.activity_count} />
          <Stat label="Time" value={formatDuration(campaign.duration_seconds)} />
          <Stat label="Distance" value={formatDistance(campaign.distance_meters)} />
          <Stat label="Per week" value={formatDuration(campaign.duration_seconds / weeksSoFar)} />
        </div>
      </div>
      {campaign.notes && <div className="card w-full text-body2 campaign-notes">{campaign.notes}</div>}
      <SchemesSection campaign={campaign} onChanged={reload} />
      <SuggestedWeekSection campaign={campaign} />

      <SectionHeading icon="flag">{focus ? 'Other goals in this campaign' : 'Goals'}</SectionHeading>
      {others.length ? (
        <div className="w-full goals-grid">{others.map(goalCard)}</div>
      ) : (
        !focus && <EmptyCard icon="flag">This campaign has no goal yet.</EmptyCard>
      )}
      <div className="row gap-2">
        <Button startIcon={<Icon name="add" size={18} />} onClick={() => setEditingGoal(null)}>
          Add a B or C goal
        </Button>
        <Button startIcon={<Icon name="link" size={18} />} onClick={() => setLinking(true)}>
          Add an existing goal
        </Button>
      </div>
      <TuneUpRaces races={tuneUps} campaignId={campaign.id} onAdded={reload} />
      {main && canPredict(main) && period.state !== 'upcoming' && (
        <>
          <SectionHeading icon="query_stats">Prediction</SectionHeading>
          <PredictionCard goal={main} campaign={campaign} />
        </>
      )}

      <SectionHeading icon="bar_chart">Training</SectionHeading>
      <div className="w-full graphs-grid campaign-charts">
        <ChartCard caption="Hours per week, with the campaign's phases behind them. Click a week to see its activities.">
          <Plot data={volume[0]} layout={volume[1]} style={{ height: 380 }} />
        </ChartCard>
        <CampaignFitness campaign={campaign} phases={phases} />
      </div>
      <CompareCampaigns campaign={campaign} weeks={weeks} campaigns={campaigns} />

      <SectionHeading icon="list">
        Activities ({counted.length}
        {counted.length !== campaign.activities.length ? ` of ${campaign.activities.length}` : ''})
      </SectionHeading>
      <ActivityWeeks weeks={weeks} activities={campaign.activities} onToggle={toggle} />

      <PaceBandDialog goal={paceBand} onClose={() => setPaceBand(null)} />
      <CampaignDialog open={editing} campaign={campaign} onClose={() => setEditing(false)} onSaved={reload} />
      <LinkGoalDialog open={linking} campaign={campaign} goals={goals} onClose={() => setLinking(false)} onLinked={reload} />
      <GoalDialog
        open={editingGoal !== undefined}
        goal={editingGoal ?? null}
        campaignId={campaign.id}
        campaignSport={focus.sport}
        onClose={() => setEditingGoal(undefined)}
        onSaved={reload}
      />
      <ConfirmDialog
        title={deletingGoal ? `Delete '${deletingGoal.name}'?` : null}
        text={
          deletingGoal?.id === focus.id
            ? `${campaign.name} goes with it: every campaign trains for its A goal. Its other goals stay, and its race stays marked as a race.`
            : 'Its race stays marked as a race.'
        }
        onClose={() => setDeletingGoal(null)}
        onConfirm={() => {
          const g = deletingGoal!
          setDeletingGoal(null)
          if (g.id === focus.id) api.delete(`/goals/${g.id}`).then(() => navigate('/goals'), (e: Error) => notify(`Failed to delete: ${e.message}`, 'error'))
          else run(api.delete(`/goals/${g.id}`), 'Failed to delete')
        }}
      />
      <ConfirmDialog
        title={deleting ? `Delete '${campaign.name}'?` : null}
        text={`${focus.name} and the activities stay; only the campaign goes.`}
        onClose={() => setDeleting(false)}
        onConfirm={removeCampaign}
      />
    </>
  )
}
