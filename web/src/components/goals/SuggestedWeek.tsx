// This week's suggested running sessions, ticked off by the runs done: on the campaign page,
// and on the dashboard for the campaign running now.
// The same as mobile/src/components/goals/SuggestedWeek.tsx.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs } from '../../lib/api'
import { formatDate } from '@kinetic/shared/format/format'
import { canPredict, effortSport } from '@kinetic/shared/goals/campaignTools'
import { mainGoal } from '@kinetic/shared/goals/goals'
import { usePredictionChoice, useTandaEffect } from '../MethodPicker'
import { HARD_SESSIONS, MATCHING_TEXT, campaignSuggestedWeek, dashboardCampaign, kmText, paceSourceText } from '@kinetic/shared/goals/suggestedWeek'
import type { SuggestedSession, SuggestedWeek } from '@kinetic/shared/goals/suggestedWeek'
import { addDays } from '@kinetic/shared/training/training'
import type { BestEffortRow, Campaign, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { Icon } from '../icons'
import { SectionHeading } from '../PageHeader'

const SESSION_ICONS: Record<SuggestedSession['type'], string> = {
  easy: 'directions_run',
  long: 'route',
  tempo: 'speed',
  intervals: 'repeat',
  race_pace: 'timer',
  recovery: 'self_improvement',
  shakeout: 'directions_walk',
  race: 'sports_score',
}

const excludedOf = (campaign: CampaignDetail) => new Set(campaign.activities.filter((a) => a.excluded).map((a) => a.id))

/** A week's sessions; with `campaign` its name links to the campaign page (on the dashboard). */
export function SuggestedWeekCard({ week, main, campaign }: { week: SuggestedWeek; main: Goal | null; campaign?: Pick<Campaign, 'id' | 'name'> }) {
  const done = week.sessions.filter((s) => s.done).length
  return (
    <div className="card w-full suggested-week">
      <div className="row items-center justify-between w-full">
        <span className="card-label">
          {campaign && (
            <>
              <Link to={`/campaigns/${campaign.id}`} className="suggested-week-campaign">
                {campaign.name}
              </Link>{' '}
              ·{' '}
            </>
          )}
          Week {week.week} · {week.phase} · {formatDate(week.start)} – {formatDate(addDays(week.end, -1))}
        </span>
        <span className="text-caption text-grey-6">
          {done} of {week.sessions.length} done · {Number((week.doneMeters / 1000).toFixed(1))} of ≈ {kmText(week.plannedMeters)}
        </span>
      </div>
      <div className="column w-full">
        {week.sessions.map((s, i) => (
          <div key={i} className={`row items-start no-wrap gap-3 w-full suggested-session ${s.done ? 'suggested-session--done' : ''}`}>
            <Icon
              name={s.done ? 'check_circle' : SESSION_ICONS[s.type]}
              size={22}
              className={s.done ? 'text-positive' : HARD_SESSIONS.has(s.type) ? 'text-primary' : 'text-grey-6'}
            />
            <div className="column gap-0 min-w-0 flex-1">
              <span className="text-weight-medium">
                {s.title}
                {/* The detail starts with the distance, except for hard sessions with a warm-up */}
                {HARD_SESSIONS.has(s.type) && <span className="text-grey-6"> · {kmText(s.meters)} in all</span>}
              </span>
              <span className="text-caption text-grey-6">{s.detail}</span>
              {s.done && (
                <span className="text-caption">
                  Done: <Link to={`/activity/${s.done.id}`}>{s.done.name}</Link> on {formatDate(s.done.date)} ({kmText(s.done.meters)})
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      {week.extra.length > 0 && (
        <div className="text-caption text-grey-6">
          Also ran:{' '}
          {week.extra.map((a, i) => (
            <span key={a.id}>
              {i > 0 && ', '}
              <Link to={`/activity/${a.id}`}>{a.name}</Link> ({kmText(a.meters)})
            </span>
          ))}
        </div>
      )}
      <div className="text-caption text-grey-6">
        {week.notes.join(' ')} {paceSourceText(week.paceSource, main)} {MATCHING_TEXT}
      </div>
    </div>
  )
}

/** The campaign page's suggested sessions for this week, or nothing outside the campaign. */
export function SuggestedWeekSection({ campaign }: { campaign: CampaignDetail }) {
  const main = mainGoal(campaign.goals)
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  // Without a target the paces come from the predicted finish time
  const wantsPrediction = !!main && !main.target_seconds && canPredict(main)
  const effortsFor = wantsPrediction ? effortSport(main!.sport) : null
  useEffect(() => {
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [])
  useEffect(() => {
    if (!effortsFor) return
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport: effortsFor })}`)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [effortsFor])
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const week = useMemo(() => {
    if (!overview || (effortsFor && !efforts)) return null
    return campaignSuggestedWeek(campaign, overview.activities, efforts, excludedOf(campaign), undefined, choice, tanda)
  }, [overview, efforts, effortsFor, campaign, choice, tanda])

  if (!week) return null
  return (
    <>
      <SectionHeading icon="event_note">This week</SectionHeading>
      {week.kind === 'none' ? (
        <div className="card w-full text-body2 text-grey-6">{week.reason}</div>
      ) : (
        <SuggestedWeekCard week={week} main={main} />
      )}
    </>
  )
}

/**
 * The dashboard's suggested sessions, for the campaign running now (the next goal's first),
 * from the training and efforts the dashboard already has. Nothing without such a campaign.
 */
export function DashboardWeek({ campaigns, next, training, efforts }: {
  campaigns: Campaign[]
  next: Goal | null
  training: TrainingOverview | null
  efforts: BestEffortRow[] | null
}) {
  const chosen = useMemo(() => dashboardCampaign(campaigns, next), [campaigns, next])
  // The campaign's own activities say which were taken out of it
  const [detail, setDetail] = useState<CampaignDetail | null>(null)
  useEffect(() => {
    if (!chosen) return
    let current = true
    api
      .get<CampaignDetail>(`/campaigns/${chosen.id}`)
      .then((d) => current && setDetail(d))
      .catch(() => current && setDetail(null))
    return () => {
      current = false
    }
  }, [chosen])
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const week = useMemo(() => {
    if (!chosen || !training || !efforts || detail?.id !== chosen.id) return null
    return campaignSuggestedWeek(detail, training.activities, efforts, excludedOf(detail), undefined, choice, tanda)
  }, [chosen, detail, training, efforts, choice, tanda])

  if (!chosen || !week || week.kind !== 'week') return null
  return (
    <>
      <SectionHeading icon="event_note" more={['Campaign', `/campaigns/${chosen.id}`]}>
        This week&apos;s sessions
      </SectionHeading>
      <SuggestedWeekCard week={week} main={mainGoal(detail!.goals)} campaign={chosen} />
    </>
  )
}
