// The campaign page's schemes: different ways to train towards the main goal, each played out
// week by week and projected to race day, to choose from; once chosen, the weekly suggestions
// follow it. The same as mobile/src/components/goals/Schemes.tsx.
import { useEffect, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import { Button, ToggleButton, ToggleButtonGroup } from '@mui/material'
import { api, qs } from '../../lib/api'
import { formatDate } from '@kinetic/shared/format'
import { formatTimeInput } from '@kinetic/shared/time'
import { effortSport, PHASE_COLORS } from '@kinetic/shared/campaignTools'
import { chanceText, sameScheme, SCHEME_COLORS, schemeText, suggestSchemes } from '@kinetic/shared/campaignSchemes'
import type { SchemeWeek, SuggestedScheme } from '@kinetic/shared/campaignSchemes'
import { calibrationText, VERDICT_LABELS } from '@kinetic/shared/fitnessProjection'
import { mainGoal } from '@kinetic/shared/goals'
import { METHOD_DESCRIPTIONS, METHOD_LABELS, methodAvailability, pickMethod } from '@kinetic/shared/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '@kinetic/shared/predictionMethods'
import { canSuggest, kmText } from '@kinetic/shared/suggestedWeek'
import type { BestEffortRow, CampaignDetail, CampaignScheme, TrainingOverview } from '@kinetic/shared/types'
import { useNotify } from '../Notify'
import { Icon } from '../icons'
import { SectionHeading } from '../PageHeader'

/** Which prediction method projects the schemes; methods without enough data are locked, with why. */
function MethodPicker({ methods, value, onChange }: { methods: MethodAvailability[]; value: PredictionMethod; onChange: (m: PredictionMethod) => void }) {
  const current = methods.find((m) => m.method === value)
  const locked = methods.filter((m) => !m.available)
  return (
    <div className="column gap-1 w-full scheme-methods">
      <div className="row items-center gap-2 flex-wrap">
        <span className="text-body2 text-weight-bold">Predicted with</span>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={value}
          aria-label="Prediction method"
          onChange={(_, next: PredictionMethod | null) => next && onChange(next)}
        >
          {methods.map((m) => (
            <ToggleButton key={m.method} value={m.method} disabled={!m.available} sx={{ px: 1.5, py: 0.25, gap: 0.5 }}>
              {!m.available && <Icon name="lock" size={14} />}
              {METHOD_LABELS[m.method]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </div>
      <span className="text-caption text-grey-6">
        {METHOD_DESCRIPTIONS[value]} {current?.available ? current.detail : ''}
      </span>
      {locked.map((m) => (
        <span key={m.method} className="row items-start no-wrap gap-1 text-caption text-grey-6">
          <Icon name="info" size={14} className="shrink-0" />
          <span>
            <b>{METHOD_LABELS[m.method]} unavailable:</b> {m.available ? '' : m.reason}
          </span>
        </span>
      ))}
    </div>
  )
}

/** The weekly distance of a scheme as bars, coloured by phase. */
function WeekBars({ weeks }: { weeks: SchemeWeek[] }) {
  const most = Math.max(1, ...weeks.map((w) => w.meters))
  return (
    <div className="scheme-bars" role="img" aria-label={`Weekly distance from ${kmText(weeks[0]?.meters ?? 0)} up to ${kmText(most)}`}>
      {weeks.map((w) => (
        <div
          key={w.week}
          className={`scheme-bar ${w.light ? 'scheme-bar--light' : ''}`}
          style={{ height: `${Math.max(6, (w.meters / most) * 100)}%`, background: PHASE_COLORS[w.phase] }}
          title={`Week ${w.week} · ${w.phase} · ${kmText(w.meters)}${w.light ? ' (lighter)' : ''} · long run ${kmText(w.longMeters)}`}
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
  saving,
  onChoose,
}: {
  s: SuggestedScheme
  target: number | null
  chosen: boolean
  saving: boolean
  onChoose?: () => void
}) {
  const p = s.projection
  return (
    <div
      className={`card scheme-card ${chosen ? 'scheme-card--chosen' : ''}`}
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
          <span className="goal-number">{formatTimeInput(Math.round(p.seconds))}</span>
          <span className="text-caption text-grey-6">
            Projected on race day, likely {formatTimeInput(Math.round(p.low))}–{formatTimeInput(Math.round(p.high))}
          </span>
          {target && s.chance !== null && (
            <span className="text-caption">
              <b>{chanceText(s.chance)}</b> chance of {formatTimeInput(target)}
            </span>
          )}
        </div>
      ) : (
        <span className="text-caption text-grey-6">No finish time projected with this method.</span>
      )}
      <WeekBars weeks={s.weeks} />
      <ul className="scheme-facts text-body2">
        <li>{s.scheme.runs_per_week} runs a week</li>
        <li>Up to {kmText(s.peakMeters)} a week</li>
        <li>Long runs up to {kmText(s.longestRun)}</li>
        <li>
          {s.scheme.hard_build} hard session{s.scheme.hard_build === 1 ? '' : 's'} a week in the build, {s.scheme.hard_peak} at the peak
        </li>
        <li>Up to {Math.round(s.scheme.ramp * 100)}% more a week</li>
      </ul>
      {s.notes.length > 0 && <div className="text-caption scheme-notes">{s.notes.join(' ')}</div>}
      {onChoose && (
        <Button variant={chosen ? 'outlined' : 'contained'} disabled={chosen || saving} onClick={onChoose} className="scheme-choose">
          {chosen ? 'Your scheme' : 'Use this scheme'}
        </Button>
      )}
    </div>
  )
}

/**
 * The campaign's schemes: the chosen one, with a way to change it, or the suggestions to pick
 * from. Nothing for a campaign that is over or whose main goal cannot lead suggestions.
 */
export function SchemesSection({ campaign, onChanged }: { campaign: CampaignDetail; onChanged: () => void }) {
  const notify = useNotify()
  const main = mainGoal(campaign.goals)
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<BestEffortRow[] | null>(null)
  const [changing, setChanging] = useState(false)
  const [saving, setSaving] = useState(false)
  const [choice, setChoice] = useState<PredictionMethod | null>(null)
  const suggestible = canSuggest(main)
  const sport = suggestible ? effortSport(main!.sport) : null
  useEffect(() => {
    if (!suggestible) return
    api.get<TrainingOverview>('/training').then(setOverview).catch(() => setOverview(null))
  }, [suggestible])
  useEffect(() => {
    if (!sport) return
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport })}`)
      .then(setEfforts)
      .catch(() => setEfforts([]))
  }, [sport])
  const methods = useMemo(
    () => (overview && efforts && suggestible ? methodAvailability(main!, overview.activities, efforts) : []),
    [overview, efforts, suggestible, main],
  )
  const method = pickMethod(methods, choice)
  const suggestions = useMemo(
    () =>
      overview && efforts
        ? suggestSchemes(campaign, main, overview.activities, { efforts, maxHr: overview.thresholds.max_hr, chosen: campaign.scheme, method })
        : null,
    [overview, efforts, campaign, main, method],
  )
  const picker = <MethodPicker methods={methods} value={method} onChange={setChoice} />

  if (!suggestible || !overview || !efforts) return null
  if (!suggestions) {
    // Over, or no longer suggestible: just say what it was
    return campaign.scheme ? <div className="card w-full text-body2 text-grey-6">Scheme · {schemeText(campaign.scheme)}</div> : null
  }

  const save = async (scheme: CampaignScheme | null) => {
    setSaving(true)
    try {
      await api.patch(`/campaigns/${campaign.id}`, { scheme })
      setChanging(false)
      notify(scheme ? 'The weekly suggestions follow this scheme now' : 'The weekly suggestions follow your recent training again', 'success')
      onChanged()
    } catch (error) {
      notify(`Failed to save the scheme: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const target = main!.target_seconds
  const { chosen } = suggestions
  if (chosen && !changing) {
    return (
      <>
        <SectionHeading icon="alt_route">Scheme</SectionHeading>
        {picker}
        <div className="w-full scheme-chosen">
          <SchemeCard s={chosen} target={target} chosen saving={saving} />
          <div className="column gap-2 scheme-chosen-side">
            <span className="text-body2">
              The weekly suggestions follow this scheme: {chosen.summary}. It was played out from your running of the last weeks (
              {kmText(suggestions.baselineMeters)} a week) to {main!.name}
              {main!.date ? ` on ${formatDate(main!.date)}` : ''}.
            </span>
            {suggestions.calibration && <span className="text-caption text-grey-6">{calibrationText(suggestions.calibration)}</span>}
            <div className="row gap-2">
              <Button variant="outlined" onClick={() => setChanging(true)}>
                Change scheme
              </Button>
              <Button disabled={saving} onClick={() => save(null)}>
                Stop following it
              </Button>
            </div>
          </div>
        </div>
      </>
    )
  }

  const reachable = suggestions.schemes.some((s) => s.verdict === 'on_track')
  return (
    <>
      <SectionHeading icon="alt_route">{campaign.scheme ? 'Change scheme' : 'Choose a scheme'}</SectionHeading>
      {picker}
      <div className="column gap-1 w-full">
        <span className="text-body2">
          Ways to train towards {main!.name}, each played out week by week from your running lately ({kmText(suggestions.baselineMeters)}{' '}
          a week) to race day. The finish times are projections from how your fitness would grow: a guide, not a promise.
        </span>
        {target && !reachable && (
          <span className="text-body2 scheme-warning">
            No scheme is on track for {formatTimeInput(target)} by race day.
            {suggestions.realisticSeconds && <> A realistic target for this campaign is about {formatTimeInput(Math.round(suggestions.realisticSeconds))}.</>}
          </span>
        )}
      </div>
      <div className="w-full schemes-grid">
        {suggestions.schemes.map((s) => (
          <SchemeCard
            key={s.scheme.key}
            s={s}
            target={target}
            chosen={sameScheme(s.scheme, campaign.scheme)}
            saving={saving}
            onChoose={() => save(s.scheme)}
          />
        ))}
      </div>
      <div className="text-caption text-grey-6">
        {suggestions.calibration ? `${calibrationText(suggestions.calibration)} ` : ''}
        On track: at least a 75% chance of making the target. Bars are the weekly distance, coloured by phase.
        {campaign.scheme && (
          <>
            {' '}
            <a href="#" onClick={(e) => (e.preventDefault(), setChanging(false))}>
              Keep the current scheme
            </a>
          </>
        )}
      </div>
    </>
  )
}
