// The campaign screen's schemes: different ways to train towards the main goal, each played out
// week by week and projected to race day, to choose from; once chosen, the weekly suggestions
// follow it. The same as web/src/components/goals/Schemes.tsx.
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { formatDate } from '@kinetic/shared/format'
import { formatTimeInput } from '@kinetic/shared/time'
import { effortSport, PHASE_COLORS } from '@kinetic/shared/campaignTools'
import { chanceText, hardText, sameScheme, SCHEME_COLORS, schemeText, suggestSchemes } from '@kinetic/shared/campaignSchemes'
import type { SchemeWeek, SuggestedScheme } from '@kinetic/shared/campaignSchemes'
import { calibrationText, VERDICT_LABELS } from '@kinetic/shared/fitnessProjection'
import type { ProjectionVerdict } from '@kinetic/shared/fitnessProjection'
import { mainGoal } from '@kinetic/shared/goals'
import { METHOD_DESCRIPTIONS, METHOD_LABELS, methodAvailability, pickMethod } from '@kinetic/shared/predictionMethods'
import type { MethodAvailability, PredictionMethod } from '@kinetic/shared/predictionMethods'
import { canSuggest, kmText } from '@kinetic/shared/suggestedWeek'
import type { BestEffortRow, CampaignDetail, CampaignScheme, TrainingOverview } from '@kinetic/shared/types'
import { useNotify } from '../Notify'
import { Button, Caption, Card, SectionHeading, T, Toggle, useColors } from '../ui'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'

const AMBER = '#d97706'

function useVerdictColor(): (v: ProjectionVerdict) => string {
  const c = useColors()
  return (v) => (v === 'on_track' ? c.positive : v === 'stretch' ? AMBER : c.negative)
}

/** The weekly distance of a scheme as bars, coloured by phase. */
function WeekBars({ weeks }: { weeks: SchemeWeek[] }) {
  const most = Math.max(1, ...weeks.map((w) => w.meters))
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 48 }}
      accessible
      accessibilityLabel={`Weekly distance from ${kmText(weeks[0]?.meters ?? 0)} up to ${kmText(most)}`}
    >
      {weeks.map((w) => (
        <View
          key={w.week}
          style={{
            flex: 1,
            height: `${Math.max(6, (w.meters / most) * 100)}%`,
            backgroundColor: PHASE_COLORS[w.phase],
            opacity: w.light ? 0.45 : 0.85,
            borderTopLeftRadius: 2,
            borderTopRightRadius: 2,
          }}
        />
      ))}
    </View>
  )
}

/** One scheme: its projection against the target, its weeks and what it asks. */
function SchemeCard({ s, target, chosen, saving, onChoose }: {
  s: SuggestedScheme
  target: number | null
  chosen: boolean
  saving: boolean
  onChoose?: () => void
}) {
  const c = useColors()
  const verdictColor = useVerdictColor()
  const p = s.projection
  return (
    <Card
      style={{
        gap: 8,
        ...(chosen ? { borderColor: c.primary, borderWidth: 2 } : {}),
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
          <T style={{ fontSize: 22, fontWeight: '800' }}>{formatTimeInput(Math.round(p.seconds))}</T>
          <Caption>
            Projected on race day, likely {formatTimeInput(Math.round(p.low))}–{formatTimeInput(Math.round(p.high))}
          </Caption>
          {target && s.chance !== null && (
            <T style={{ fontSize: 12 }}>
              <T style={{ fontSize: 12, fontWeight: '700' }}>{chanceText(s.chance)}</T> chance of {formatTimeInput(target)}
            </T>
          )}
        </View>
      ) : (
        <Caption>No finish time projected with this method.</Caption>
      )}
      <WeekBars weeks={s.weeks} />
      <T style={{ fontSize: 13 }}>
        {s.scheme.runs_per_week} runs a week · up to {kmText(s.peakMeters)} a week · long runs up to {kmText(s.longestRun)} · {hardText(s.scheme)} ·
        up to {Math.round(s.scheme.ramp * 100)}% more a week
      </T>
      {s.notes.length > 0 && <T style={{ fontSize: 12, color: AMBER }}>{s.notes.join(' ')}</T>}
      {onChoose && <Button title={chosen ? 'Your scheme' : 'Use this scheme'} variant={chosen ? 'outlined' : 'contained'} disabled={chosen || saving} onPress={onChoose} />}
    </Card>
  )
}

/** Which prediction method projects the schemes; methods without enough data are locked, with why. */
function MethodPicker({ methods, value, onChange }: { methods: MethodAvailability[]; value: PredictionMethod; onChange: (m: PredictionMethod) => void }) {
  const current = methods.find((m) => m.method === value)
  return (
    <View style={{ gap: 4 }}>
      <T style={{ fontSize: 13, fontWeight: '700' }}>Predicted with</T>
      <Toggle<PredictionMethod>
        value={value}
        onChange={onChange}
        options={methods.map((m): [PredictionMethod, string] => [m.method, METHOD_LABELS[m.method]])}
        disabled={methods.filter((m) => !m.available).map((m) => m.method)}
      />
      <Caption>
        {METHOD_DESCRIPTIONS[value]} {current?.available ? current.detail : ''}
      </Caption>
      {methods.map((m) =>
        m.available ? null : (
          <Caption key={m.method}>
            {METHOD_LABELS[m.method]} unavailable: {m.reason}
          </Caption>
        ),
      )}
    </View>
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
  const suggestible = canSuggest(main)
  const { data: overview } = useApi<TrainingOverview>(suggestible ? '/training' : null)
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    suggestible ? `/best-efforts?sport=${encodeURIComponent(effortSport(main!.sport))}` : null,
  )
  const [changing, setChanging] = useState(false)
  const [saving, setSaving] = useState(false)
  const [choice, setChoice] = useState<PredictionMethod | null>(null)
  const loaded = !!overview && (!!efforts || !!effortsError)
  const methods = useMemo(
    () => (loaded && suggestible ? methodAvailability(main!, overview!.activities, efforts ?? []) : []),
    [loaded, suggestible, main, overview, efforts],
  )
  const method = pickMethod(methods, choice)
  const suggestions = useMemo(
    () =>
      loaded
        ? suggestSchemes(campaign, main, overview!.activities, { efforts: efforts ?? [], maxHr: overview!.thresholds.max_hr, chosen: campaign.scheme, method })
        : null,
    [loaded, overview, efforts, campaign, main, method],
  )
  const picker = <MethodPicker methods={methods} value={method} onChange={setChoice} />

  if (!suggestible || !loaded) return null
  if (!suggestions) {
    return campaign.scheme ? (
      <Card>
        <T muted>Scheme · {schemeText(campaign.scheme)}</T>
      </Card>
    ) : null
  }

  const save = async (scheme: CampaignScheme | null) => {
    setSaving(true)
    try {
      await api.patch(`/campaigns/${campaign.id}`, { scheme })
      setChanging(false)
      notify(scheme ? 'The weekly suggestions follow this scheme now' : 'The weekly suggestions follow your recent training again', 'success')
      onChanged()
    } catch (e) {
      notify(`Failed to save the scheme: ${(e as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  const target = main!.target_seconds
  const { chosen } = suggestions
  if (chosen && !changing) {
    return (
      <>
        <SectionHeading icon="alt_route" title="Scheme" />
        {picker}
        <SchemeCard s={chosen} target={target} chosen saving={saving} />
        <Caption>
          The weekly suggestions follow this scheme. It was played out from your running of the last weeks ({kmText(suggestions.baselineMeters)} a
          week) to {main!.name}
          {main!.date ? ` on ${formatDate(main!.date)}` : ''}. {suggestions.calibration ? calibrationText(suggestions.calibration) : ''}
        </Caption>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button title="Change scheme" variant="outlined" onPress={() => setChanging(true)} />
          <Button title="Stop following it" variant="text" disabled={saving} onPress={() => save(null)} />
        </View>
      </>
    )
  }

  const reachable = suggestions.schemes.some((s) => s.verdict === 'on_track')
  return (
    <>
      <SectionHeading
        icon="alt_route"
        title={campaign.scheme ? 'Change scheme' : 'Choose a scheme'}
        caption={`Played out week by week from your running lately (${kmText(suggestions.baselineMeters)} a week) to race day: a guide, not a promise.`}
      />
      {picker}
      {target && !reachable && (
        <T style={{ color: c.negative }}>
          No scheme is on track for {formatTimeInput(target)} by race day.
          {suggestions.realisticSeconds ? ` A realistic target for this campaign is about ${formatTimeInput(Math.round(suggestions.realisticSeconds))}.` : ''}
        </T>
      )}
      {suggestions.schemes.map((s) => (
        <SchemeCard key={s.scheme.key} s={s} target={target} chosen={sameScheme(s.scheme, campaign.scheme)} saving={saving} onChoose={() => save(s.scheme)} />
      ))}
      <Caption>
        {suggestions.calibration ? `${calibrationText(suggestions.calibration)} ` : ''}
        On track: at least a 75% chance of making the target. Bars are the weekly distance, coloured by phase.
      </Caption>
      {campaign.scheme && <Button title="Keep the current scheme" variant="text" onPress={() => setChanging(false)} />}
    </>
  )
}
