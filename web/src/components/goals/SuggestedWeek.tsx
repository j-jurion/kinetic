// This week's suggested running sessions on the campaign page, ticked off by the runs done.
// The same as mobile/src/components/goals/SuggestedWeek.tsx.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, qs } from '../../lib/api'
import { formatDate } from '@kinetic/shared/format'
import { canPredict, effortSport, predictToday } from '@kinetic/shared/campaignTools'
import { HARD_SESSIONS, kmText, paceSourceText, suggestedWeek } from '@kinetic/shared/suggestedWeek'
import type { SuggestedSession } from '@kinetic/shared/suggestedWeek'
import { addDays } from '@kinetic/shared/training'
import type { BestEffortRow, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/types'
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

/** The campaign's suggested sessions for this week, or nothing outside the campaign. */
export function SuggestedWeekSection({ campaign, main }: { campaign: CampaignDetail; main: Goal | null }) {
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  // Without a target the paces come from the predicted finish time
  const wantsPrediction = !!main && !main.target_seconds && canPredict(main)
  useEffect(() => {
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [])
  useEffect(() => {
    if (!wantsPrediction) return
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport: effortSport(main!.sport) })}`)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [wantsPrediction, main])
  const week = useMemo(() => {
    if (!overview || (wantsPrediction && !efforts)) return null
    const predicted = wantsPrediction ? predictToday(main!, efforts!, new Date(), overview.activities)?.seconds : null
    const excludedIds = new Set(campaign.activities.filter((a) => a.excluded).map((a) => a.id))
    return suggestedWeek(campaign, main, overview.activities, { predictedSeconds: predicted, excludedIds })
  }, [overview, efforts, wantsPrediction, campaign, main])

  if (!week) return null
  if (week.kind === 'none') {
    return (
      <>
        <SectionHeading icon="event_note">This week</SectionHeading>
        <div className="card w-full text-body2 text-grey-6">{week.reason}</div>
      </>
    )
  }
  const done = week.sessions.filter((s) => s.done).length
  return (
    <>
      <SectionHeading icon="event_note">This week</SectionHeading>
      <div className="card w-full suggested-week">
        <div className="row items-center justify-between w-full">
          <span className="card-label">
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
          {week.notes.join(' ')} {paceSourceText(week.paceSource, main)} Suggestions follow your running; set an activity&apos;s kind (long
          run, tempo, interval) to tick off the right session.
        </div>
      </div>
    </>
  )
}
