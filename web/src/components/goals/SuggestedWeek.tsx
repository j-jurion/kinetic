// This week's suggested sessions, ticked off by the runs, rides or swims done: on the campaign page,
// and on the dashboard for the campaign running now.
// The same as mobile/src/components/goals/SuggestedWeek.tsx.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../../lib/api'
import { formatDate } from '@kinetic/shared/format/format'
import { mainGoal } from '@kinetic/shared/goals/goals'
import { usePredictionChoice, useTandaEffect } from '../MethodPicker'
import {
  HARD_SESSIONS,
  campaignSuggestedWeek,
  dashboardCampaign,
  needsEfforts,
  effortsPath,
  progressText,
  sportProgress,
  weekPaceText,
  wordingProfile,
} from '@kinetic/shared/goals/suggestedWeek'
import type { SuggestedSession, SuggestedWeek } from '@kinetic/shared/goals/suggestedWeek'
import { addDays } from '@kinetic/shared/training/training'
import type { BestEffortRow, Campaign, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/core/types'
import { Icon, SportIcon } from '../icons'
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
  brick: 'link',
}

/** A sport's own icon for its easy sessions; running has them in SESSION_ICONS. */
const EASY_ICONS: Record<string, string> = { swimming: 'pool', cycling: 'directions_bike' }

/** A session's icon: the easy ones show the sport, and in a week of several sports all of them do. */
const sessionIcon = (s: Pick<SuggestedSession, 'type' | 'sport'>, sport: string) =>
  s.sport ? (EASY_ICONS[s.sport] ?? SESSION_ICONS.easy) : ((s.type === 'easy' || s.type === 'shakeout') && EASY_ICONS[sport]) || SESSION_ICONS[s.type]

const excludedOf = (campaign: CampaignDetail) => new Set(campaign.activities.filter((a) => a.excluded).map((a) => a.id))

/** A week's sessions; with `campaign` its name links to the campaign page (on the dashboard). */
export function SuggestedWeekCard({ week, main, campaign }: { week: SuggestedWeek; main: Goal | null; campaign?: Pick<Campaign, 'id' | 'name'> }) {
  const done = week.sessions.filter((s) => s.done).length
  const profile = wordingProfile(main)
  const vol = profile.volumeText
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
          {done} of {week.sessions.length} done · {progressText(week.doneVolume, week.plannedVolume, profile)}
        </span>
      </div>
      {week.bySport && (
        <div className="row items-center gap-3 w-full text-caption">
          {sportProgress(week, profile).map((s) => (
            <span key={s.sport} className="row items-center no-wrap gap-1">
              <SportIcon sport={s.sport} size={16} />
              {s.text}
            </span>
          ))}
        </div>
      )}
      <div className="column w-full">
        {week.sessions.map((s, i) => (
          <div key={i} className={`row items-start no-wrap gap-3 w-full suggested-session ${s.done ? 'suggested-session--done' : ''}`}>
            <Icon
              name={s.done ? 'check_circle' : sessionIcon(s, profile.key)}
              size={22}
              className={s.done ? 'text-positive' : HARD_SESSIONS.has(s.type) ? 'text-primary' : 'text-grey-6'}
            />
            <div className="column gap-0 min-w-0 flex-1">
              <span className="text-weight-medium">
                {s.title}
                {/* The detail starts with the distance or time, except for hard sessions with a warm-up */}
                {HARD_SESSIONS.has(s.type) && <span className="text-grey-6"> · {vol(s.volume)} in all</span>}
              </span>
              <span className="text-caption text-grey-6">{s.detail}</span>
              {s.done && (
                <span className="text-caption">
                  Done: <Link to={`/activity/${s.done.id}`}>{s.done.name}</Link> on {formatDate(s.done.date)} ({vol(s.done.volume)})
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      {week.extra.length > 0 && (
        <div className="text-caption text-grey-6">
          Also {profile.pastTense}:{' '}
          {week.extra.map((a, i) => (
            <span key={a.id}>
              {i > 0 && ', '}
              <Link to={`/activity/${a.id}`}>{a.name}</Link> ({vol(a.volume)})
            </span>
          ))}
        </div>
      )}
      <div className="text-caption text-grey-6">
        {week.notes.join(' ')} {weekPaceText(week, main)} {profile.matchingText}
      </div>
    </div>
  )
}

/** The campaign page's suggested sessions for this week, or nothing outside the campaign. */
export function SuggestedWeekSection({ campaign }: { campaign: CampaignDetail }) {
  const main = mainGoal(campaign.goals)
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  // Paces that come from best efforts: the predicted finish, a swim's threshold pace, or both for a multisport race
  const wantsEfforts = needsEfforts(main)
  const effortsFor = wantsEfforts ? effortsPath(main!) : null
  useEffect(() => {
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [])
  useEffect(() => {
    if (!effortsFor) return
    api
      .get<BestEffortRow[]>(effortsFor)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [effortsFor])
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const week = useMemo(() => {
    if (!overview || (effortsFor && !efforts)) return null
    return campaignSuggestedWeek(campaign, overview.activities, efforts, excludedOf(campaign), undefined, choice, tanda, overview.thresholds.max_hr)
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
    return campaignSuggestedWeek(detail, training.activities, efforts, excludedOf(detail), undefined, choice, tanda, training.thresholds.max_hr)
  }, [chosen, detail, training, efforts, choice, tanda])

  if (!chosen || !week || week.kind !== 'week') return null
  return <SuggestedWeekCard week={week} main={mainGoal(detail!.goals)} campaign={chosen} />
}
