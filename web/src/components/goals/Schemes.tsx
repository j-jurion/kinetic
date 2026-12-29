// The campaign page's schemes: different ways to train towards the main goal, each played out
// week by week and projected to race day, to choose from; once chosen, the weekly suggestions
// follow it. The same as mobile/src/components/goals/Schemes.tsx.
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button } from '@mui/material'
import { api } from '../../lib/api'
import { formatDate } from '@kinetic/shared/format/format'
import { formatTimeInput } from '@kinetic/shared/format/time'
import { PHASE_COLORS } from '@kinetic/shared/goals/campaignTools'
import { RANGE_TEXT, rangeText, SEARCH_TEXT, chanceText, SCHEME_COLORS, schemeCards, schemeText, suggestSchemes } from '@kinetic/shared/goals/campaignSchemes'
import type { DoneWeek, SchemeWeek, SuggestedScheme } from '@kinetic/shared/goals/campaignSchemes'
import { calibrationText, VERDICT_LABELS } from '@kinetic/shared/goals/fitnessProjection'
import { goalDayText, mainGoal } from '@kinetic/shared/goals/goals'
import { methodAvailability } from '@kinetic/shared/goals/predictionMethods'
import { canSuggest, effortsPath, wordingProfile } from '@kinetic/shared/goals/suggestedWeek'
import type { SportProfile } from '@kinetic/shared/goals/profiles'
import type { BestEffortRow, CampaignDetail, CampaignScheme, TrainingOverview } from '@kinetic/shared/core/types'
import { useNotify } from '../Notify'
import { SectionHeading } from '../PageHeader'
import { MethodPicker, usePredictionMethod, useTandaEffect } from '../MethodPicker'

/**
 * The weekly distance over the whole campaign as bars, coloured by phase: the finished weeks as
 * they were run, then the scheme's, with the current week outlined. Against `scale` (the biggest week of the schemes
 * shown side by side), so a heavier scheme has taller bars.
 */
function WeekBars({ done, weeks, current, scale, profile }: { done: DoneWeek[]; weeks: SchemeWeek[]; current: number | null; scale: number; profile: SportProfile }) {
  const vol = profile.volumeText
  const most = Math.max(1, ...weeks.map((w) => w.volume))
  const top = Math.max(most, scale)
  return (
    <div className="scheme-bars" role="img" aria-label={`Weekly ${profile.volumeNoun} over the ${done.length + weeks.length} weeks of the campaign${current ? `, now in week ${current}` : ''}, from ${vol(weeks[0]?.volume ?? 0)} now up to ${vol(most)}`}>
      {done.map((w) => (
        <div
          key={w.week}
          className="scheme-bar"
          style={{ height: `${Math.max(6, (w.volume / top) * 100)}%`, background: PHASE_COLORS[w.phase] }}
          title={`Week ${w.week} · ${w.phase} · you ${profile.pastTense} ${vol(w.volume)}`}
        />
      ))}
      {weeks.map((w) => (
        <div
          key={w.week}
          className={`scheme-bar ${w.light ? 'scheme-bar--light' : ''} ${w.week === current ? 'scheme-bar--now' : ''}`}
          style={{ height: `${Math.max(6, (w.volume / top) * 100)}%`, background: PHASE_COLORS[w.phase] }}
          title={`Week ${w.week}${w.week === current ? ' (this week)' : ''} · ${w.phase} · ${vol(w.volume)}${w.light ? ' (lighter)' : ''} · ${profile.longWord} ${vol(w.longVolume)}`}
        />
      ))}
    </div>
  )
}

/** One scheme: its projection against the target, its weeks and what it asks. */
function SchemeCard({
  s,
  target,
  chosen,
  muted,
  saving,
  onChoose,
  onStop,
  scale,
  day,
  profile,
  done,
  current,
}: {
  s: SuggestedScheme
  /** Words the card by sport. */
  profile: SportProfile
  /** The day trained for, in words: race day or the deadline. */
  day: string
  target: number | null
  chosen: boolean
  /** Another scheme is chosen: this one is shown toned down. */
  muted: boolean
  saving: boolean
  onChoose?: () => void
  /** Stop following this scheme (shown on the chosen one). */
  onStop?: () => void
  /** The biggest week of the campaign and the schemes shown, for the bars. */
  scale: number
  /** The campaign's finished weeks, before the scheme's. */
  done: DoneWeek[]
  /** The campaign week it is now, or null before the campaign starts. */
  current: number | null
}) {
  const p = s.projection
  const vol = profile.volumeText
  return (
    <div
      className={`card scheme-card ${muted ? 'scheme-card--muted' : ''}`}
      style={{ '--scheme-color': SCHEME_COLORS[s.scheme.key] } as CSSProperties}
    >
      <div className="row items-center justify-between w-full no-wrap gap-2">
        <span className="row items-center no-wrap gap-2 text-weight-bold scheme-name">
          <span className="scheme-dot" aria-hidden />
          {s.label}
        </span>
        {s.verdict && <span className={`status-pill scheme-verdict scheme-verdict--${s.verdict}`}>{VERDICT_LABELS[s.verdict]}</span>}
      </div>
      {p ? (
        <div className="column gap-0">
          <span className="row items-baseline no-wrap gap-2">
            <span className="goal-number">{formatTimeInput(Math.round(p.seconds))}</span>
            <span className="text-caption text-grey-6" title={`Likely ${formatTimeInput(Math.round(p.low))}–${formatTimeInput(Math.round(p.high))}`}>
              {rangeText(p)}
            </span>
          </span>
          <span className="text-caption text-grey-6">Projected on {day}</span>
          {target && s.chance !== null && (
            <span className="text-body2 q-mt-xs">
              <b>{chanceText(s.chance)}</b> chance of {formatTimeInput(target)}
            </span>
          )}
        </div>
      ) : (
        <span className="text-caption text-grey-6">{profile.predicts ? 'No finish time projected with this method.' : (profile.noPredictionText ?? `No finish times are projected for ${profile.volumeWord}.`)}</span>
      )}
      <WeekBars done={done} weeks={s.weeks} current={current} scale={scale} profile={profile} />
      <ul className="scheme-facts text-body2">
        <li>{profile.sessionsText(s.scheme.runs_per_week)} a week</li>
        <li>Up to {vol(s.peakVolume)} a week</li>
        <li>
          {profile.longWord[0].toUpperCase() + profile.longWord.slice(1)}s up to {vol(s.longestRun)}
        </li>
        <li>
          {s.scheme.hard_build} hard session{s.scheme.hard_build === 1 ? '' : 's'} a week in the build, {s.scheme.hard_peak} at the peak
        </li>
        <li>Up to {Math.round(s.scheme.ramp * 100)}% more a week</li>
        <li>{vol(s.totalVolume)} in total to {day}</li>
      </ul>
      {s.notes.length > 0 && <div className="text-caption scheme-notes">{s.notes.join(' ')}</div>}
      {chosen ? (
        onStop && (
          <Button variant="outlined" disabled={saving} onClick={onStop} className="scheme-choose">
            Stop following
          </Button>
        )
      ) : (
        onChoose && (
          <Button variant="contained" disabled={saving} onClick={onChoose} className="scheme-choose">
            Use this scheme
          </Button>
        )
      )}
    </div>
  )
}

/**
 * The campaign's schemes to pick from, the chosen one in full and the others toned down. Nothing for a campaign that is over or whose main goal cannot lead suggestions.
 */
export function SchemesSection({ campaign, onChanged }: { campaign: CampaignDetail; onChanged: () => void }) {
  const notify = useNotify()
  const main = mainGoal(campaign.goals)
  const profile = wordingProfile(main)
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  const [saving, setSaving] = useState(false)
  const suggestible = canSuggest(main)
  const effortsFor = suggestible ? effortsPath(main!) : null
  useEffect(() => {
    if (!suggestible) return
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [suggestible])
  useEffect(() => {
    if (!effortsFor) return
    api
      .get<BestEffortRow[]>(effortsFor)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [effortsFor])
  const methods = useMemo(
    () => (overview && efforts && suggestible && profile.predicts ? methodAvailability(main!, overview.activities, efforts) : []),
    [overview, efforts, suggestible, main],
  )
  const method = usePredictionMethod(methods)
  const tanda = useTandaEffect()
  const suggestions = useMemo(
    () =>
      overview && efforts
        ? suggestSchemes(campaign, main, overview.activities, { efforts, maxHr: overview.thresholds.max_hr, chosen: campaign.scheme, method, tanda })
        : null,
    [overview, efforts, campaign, main, method, tanda],
  )
  const picker = <MethodPicker methods={methods} value={method} />

  if (!suggestible || !overview || !efforts) return null
  if (!suggestions) {
    // Over, or no longer suggestible: just say what it was
    return campaign.scheme ? <div className="card w-full text-body2 text-grey-6">Scheme · {schemeText(campaign.scheme, profile)}</div> : null
  }

  const save = async (scheme: CampaignScheme | null) => {
    setSaving(true)
    try {
      await api.patch(`/campaigns/${campaign.id}`, { scheme })
      notify(scheme ? 'The weekly suggestions follow this scheme now' : 'The weekly suggestions follow your recent training again', 'success')
      onChanged()
    } catch (error) {
      notify(`Failed to save the scheme: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const target = main!.target_seconds
  const day = goalDayText(main)
  const { chosen } = suggestions
  const following = !!chosen
  const cards = schemeCards(suggestions)
  // The bars of all schemes on one scale, so their weekly distances compare
  const scale = Math.max(1, ...[suggestions.done, ...cards.map((x) => x.weeks)].flat().map((w) => w.volume))
  const reachable = suggestions.schemes.some((x) => x.verdict === 'on_track')
  return (
    <>
      <SectionHeading icon="alt_route">{following ? 'Scheme' : 'Choose a scheme'}</SectionHeading>
      {profile.predicts && picker}
      <div className="column gap-1 w-full">
        {chosen ? (
          <span className="text-body2">
            The weekly suggestions follow {chosen.label}: {chosen.summary}. It was played out from your {profile.volumeWord} of the last weeks (
            {profile.volumeText(suggestions.baselineVolume)} a week) to {main!.name}
            {main!.date ? ` on ${formatDate(main!.date)}` : ''}. Pick another scheme below to change it.
          </span>
        ) : (
          <span className="text-body2">
            Ways to train towards {main!.name}, each played out week by week from your {profile.volumeWord} lately (
            {profile.volumeText(suggestions.baselineVolume)} a week) to {day}.{' '}
            {profile.predicts
              ? 'The finish times are projections from how your fitness would grow: a guide, not a promise.'
              : `They follow ${profile.volumeNoun === 'time' ? 'how long the race takes' : 'the distance'}, within safe limits for ${profile.volumeWord}: a guide, not a promise.`}
          </span>
        )}
        {profile.predicts && target && !reachable && (
          <span className="text-body2 scheme-warning">
            No scheme is on track for {formatTimeInput(target)} by {day}.
            {suggestions.realisticSeconds && <> A realistic target for this campaign is about {formatTimeInput(Math.round(suggestions.realisticSeconds))}.</>}
          </span>
        )}
      </div>
      <div className="w-full schemes-grid">
        {cards.map((x) => {
          const isChosen = x === chosen
          return (
            <SchemeCard
              day={day}
              key={x.scheme.key}
              s={x}
              target={target}
              chosen={isChosen}
              muted={following && !isChosen}
              saving={saving}
              onChoose={() => save(x.scheme)}
              onStop={() => save(null)}
              scale={scale}
              profile={profile}
              done={suggestions.done}
              current={suggestions.currentWeek}
            />
          )
        })}
      </div>
      <div className="text-caption text-grey-6">
        {suggestions.calibration ? `${calibrationText(suggestions.calibration)} ` : ''}
        {suggestions.searched && `${SEARCH_TEXT} `}
        {profile.predicts && `${RANGE_TEXT} On track: at least a 75% chance of making the target. `}
        Bars are the weekly {profile.volumeNoun}, coloured by phase{suggestions.currentWeek !== null && '; the outlined one is this week'}{suggestions.done.length > 0 && `, those before it are what you ${profile.pastTense}`}.
      </div>
    </>
  )
}
