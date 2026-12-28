// The campaign screen's schemes: different ways to train towards the main goal, each played out
// week by week and projected to race day, to choose from; once chosen, the weekly suggestions
// follow it. The same as web/src/components/goals/Schemes.tsx.
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { formatTimeInput } from '@kinetic/shared/format/time'
import { effortSport, PHASE_COLORS } from '@kinetic/shared/goals/campaignTools'
import { RANGE_TEXT, rangeText, SEARCH_TEXT, chanceText, hardText, SCHEME_COLORS, schemeCards, schemeText, suggestSchemes } from '@kinetic/shared/goals/campaignSchemes'
import type { DoneWeek, SchemeWeek, SuggestedScheme } from '@kinetic/shared/goals/campaignSchemes'
import { calibrationText, VERDICT_LABELS } from '@kinetic/shared/goals/fitnessProjection'
import type { ProjectionVerdict } from '@kinetic/shared/goals/fitnessProjection'
import { goalDayText, mainGoal } from '@kinetic/shared/goals/goals'
import { methodAvailability } from '@kinetic/shared/goals/predictionMethods'
import { canSuggest, wordingProfile } from '@kinetic/shared/goals/suggestedWeek'
import type { SportProfile } from '@kinetic/shared/goals/profiles'
import type { BestEffortRow, CampaignDetail, CampaignScheme, TrainingOverview } from '@kinetic/shared/core/types'
import { useNotify } from '../Notify'
import { MethodPicker, usePredictionMethod, useTandaEffect } from '../MethodPicker'
import { Button, Caption, Card, SectionHeading, T, useColors } from '../ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'

const AMBER = '#d97706'

function useVerdictColor(): (v: ProjectionVerdict) => string {
  const c = useColors()
  return (v) => (v === 'on_track' ? c.positive : v === 'stretch' ? AMBER : c.negative)
}

/**
 * The weekly distance over the whole campaign as bars, coloured by phase: the finished weeks as
 * they were run, then the scheme's, with the current week outlined. Against `scale` (the biggest week of the schemes
 * shown side by side), so a heavier scheme has taller bars.
 */
function WeekBars({ done, weeks, current, scale, profile }: { done: DoneWeek[]; weeks: SchemeWeek[]; current: number | null; scale: number; profile: SportProfile }) {
  const c = useColors()
  const vol = profile.volumeText
  const most = Math.max(1, ...weeks.map((w) => w.volume))
  const top = Math.max(most, scale)
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 48 }}
      accessible
      accessibilityLabel={`Weekly ${profile.volumeNoun} over the ${done.length + weeks.length} weeks of the campaign${current ? `, now in week ${current}` : ''}, from ${vol(weeks[0]?.volume ?? 0)} now up to ${vol(most)}`}
    >
      {done.map((w) => (
        <View
          key={w.week}
          style={{
            flex: 1,
            height: `${Math.max(6, (w.volume / top) * 100)}%`,
            backgroundColor: PHASE_COLORS[w.phase],
            opacity: 0.85,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 2,
          }}
        />
      ))}
      {weeks.map((w) => (
        <View
          key={w.week}
          style={{
            flex: 1,
            height: `${Math.max(6, (w.volume / top) * 100)}%`,
            backgroundColor: PHASE_COLORS[w.phase],
            opacity: w.week === current ? 1 : w.light ? 0.45 : 0.85,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 2,
            ...(w.week === current ? { borderWidth: 2, borderColor: c.text } : {}),
          }}
        />
      ))}
    </View>
  )
}

/** One scheme: its projection against the target, its weeks and what it asks. */
function SchemeCard({ s, target, chosen, muted, saving, onChoose, onStop, scale, day, done, current, profile }: {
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
  const c = useColors()
  const verdictColor = useVerdictColor()
  const p = s.projection
  return (
    <Card
      style={{
        gap: 8,
        ...(muted ? { opacity: 0.7 } : {}),
        borderTopWidth: 5,
        borderTopColor: SCHEME_COLORS[s.scheme.key],
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: SCHEME_COLORS[s.scheme.key] }} />
          <T style={{ fontWeight: '700', fontSize: 16, color: SCHEME_COLORS[s.scheme.key] }}>{s.label}</T>
        </View>
        {s.verdict && <T style={{ fontWeight: '700', fontSize: 12, color: verdictColor(s.verdict) }}>{VERDICT_LABELS[s.verdict]}</T>}
      </View>
      {p ? (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <T style={{ fontSize: 22, fontWeight: '800' }}>{formatTimeInput(Math.round(p.seconds))}</T>
            <Caption>{rangeText(p)}</Caption>
          </View>
          <Caption>Projected on {day}</Caption>
          {target && s.chance !== null && (
            <T style={{ fontSize: 14, marginTop: 2 }}>
              <T style={{ fontSize: 14, fontWeight: '700' }}>{chanceText(s.chance)}</T> chance of {formatTimeInput(target)}
            </T>
          )}
        </View>
      ) : (
        <Caption>{profile.predicts ? 'No finish time projected with this method.' : `No finish times are projected for ${profile.volumeWord}.`}</Caption>
      )}
      <WeekBars done={done} weeks={s.weeks} current={current} scale={scale} profile={profile} />
      <T style={{ fontSize: 13 }}>
        {profile.sessionsText(s.scheme.runs_per_week)} a week · up to {profile.volumeText(s.peakVolume)} a week · {profile.longWord}s up to{' '}
        {profile.volumeText(s.longestRun)} · {hardText(s.scheme)} · up to {Math.round(s.scheme.ramp * 100)}% more a week ·{' '}
        {profile.volumeText(s.totalVolume)} in total to {day}
      </T>
      {s.notes.length > 0 && <T style={{ fontSize: 12, color: AMBER }}>{s.notes.join(' ')}</T>}
      {chosen ? (
        onStop && <Button title="Stop following" variant="outlined" disabled={saving} onPress={onStop} />
      ) : (
        onChoose && <Button title="Use this scheme" variant="contained" disabled={saving} onPress={onChoose} />
      )}
    </Card>
  )
}

/**
 * The campaign's schemes: the chosen one, with a way to change it, or the suggestions to pick
 * from. Nothing for a campaign that is over or whose main goal cannot lead suggestions.
 */
export function SchemesSection({ campaign, onChanged }: { campaign: CampaignDetail; onChanged: () => void }) {
  const c = useColors()
  const notify = useNotify()
  const main = mainGoal(campaign.goals)
  const profile = wordingProfile(main)
  const suggestible = canSuggest(main)
  const { data: overview } = useApi<TrainingOverview>(suggestible ? '/training' : null)
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    suggestible ? `/best-efforts?sport=${encodeURIComponent(effortSport(main!.sport))}` : null,
  )
  const [saving, setSaving] = useState(false)
  const loaded = !!overview && (!!efforts || !!effortsError)
  const methods = useMemo(
    () => (loaded && suggestible && profile.predicts ? methodAvailability(main!, overview!.activities, efforts ?? []) : []),
    [loaded, suggestible, main, overview, efforts],
  )
  const method = usePredictionMethod(methods)
  const tanda = useTandaEffect()
  const suggestions = useMemo(
    () =>
      loaded
        ? suggestSchemes(campaign, main, overview!.activities, { efforts: efforts ?? [], maxHr: overview!.thresholds.max_hr, chosen: campaign.scheme, method, tanda })
        : null,
    [loaded, overview, efforts, campaign, main, method, tanda],
  )
  const picker = <MethodPicker methods={methods} value={method} />

  if (!suggestible || !loaded) return null
  if (!suggestions) {
    return campaign.scheme ? (
      <Card>
        <T muted>Scheme · {schemeText(campaign.scheme, profile)}</T>
      </Card>
    ) : null
  }

  const save = async (scheme: CampaignScheme | null) => {
    setSaving(true)
    try {
      await api.patch(`/campaigns/${campaign.id}`, { scheme })
      notify(scheme ? 'The weekly suggestions follow this scheme now' : 'The weekly suggestions follow your recent training again', 'success')
      onChanged()
    } catch (e) {
      notify(`Failed to save the scheme: ${(e as Error).message}`, 'error')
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
      <SectionHeading
        icon="alt_route"
        title={following ? 'Scheme' : 'Choose a scheme'}
        caption={
          chosen
            ? `The weekly suggestions follow ${chosen.label}: ${chosen.summary}. Pick another scheme below to change it.`
            : `Played out week by week from your ${profile.volumeWord} lately (${profile.volumeText(suggestions.baselineVolume)} a week) to ${day}: a guide, not a promise.`
        }
      />
      {profile.predicts && picker}
      {profile.predicts && target && !reachable && (
        <T style={{ color: c.negative }}>
          No scheme is on track for {formatTimeInput(target)} by {day}.
          {suggestions.realisticSeconds ? ` A realistic target for this campaign is about ${formatTimeInput(Math.round(suggestions.realisticSeconds))}.` : ''}
        </T>
      )}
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
      <Caption>
        {suggestions.calibration ? `${calibrationText(suggestions.calibration)} ` : ''}
        {suggestions.searched && `${SEARCH_TEXT} `}
        {profile.predicts && `${RANGE_TEXT} On track: at least a 75% chance of making the target. `}
        Bars are the weekly {profile.volumeNoun}, coloured by phase{suggestions.currentWeek !== null && '; the outlined one is this week'}{suggestions.done.length > 0 && `, those before it are what you ${profile.pastTense}`}.
      </Caption>
    </>
  )
}
