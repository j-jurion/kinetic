// Set or edit a goal, start or edit a campaign: the mobile versions of the web dialogs
// (web/src/components/GoalDialogs.tsx), with the same form logic (packages/shared/src/goals/goals.ts).
import { useEffect, useMemo, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { SPORTS, distanceLabel, formatDate, formatPace, parseDateInput, sportColor, sportLabel } from '@kinetic/shared/format/format'
import { OWN_LENGTH_LABEL, chanceRangeText, formWeeks, pickedLength, suggestCampaignLength } from '@kinetic/shared/goals/campaignSchemes'
import { methodFor } from '@kinetic/shared/goals/predictionMethods'
import { usePredictionChoice, useTandaEffect } from '../MethodPicker'
import type { CampaignLength, LengthChoice } from '@kinetic/shared/goals/campaignSchemes'
import type { ProjectionVerdict } from '@kinetic/shared/goals/fitnessProjection'
import { effortSport } from '@kinetic/shared/goals/campaignTools'
import { canSuggest } from '@kinetic/shared/goals/suggestedWeek'
import {
  allowedPriorities,
  bestEffortName,
  bestEffortPick,
  bestEffortTargets,
  GOAL_RECORDS,
  GOAL_RECORD_FIELDS,
  GOAL_RECORD_LABELS,
  parseRecordInput,
  recordAmountText,
  recordGoalName,
  recordInput,
  recordTargets,
  recordUnit,
  bestPerDistance,
  joinableCampaigns,
  goalSportsFor,
  GOAL_KIND_LABELS,
  PRIORITY_LABELS,
  PR_DISTANCES,
  isPrDistance,
  RACE_PRESETS,
  campaignForm,
  campaignPayload,
  distanceInput,
  distanceUnit,
  formMeters,
  goalForm,
  goalPayload,
  goalDayText,
  goalSummary,
  hasLegs,
  mainGoal,
  paceUnit,
  pickSport,
  roadToName,
  switchTargetMode,
} from '@kinetic/shared/goals/goals'
import type { CampaignForm, GoalForm, TargetMode } from '@kinetic/shared/goals/goals'
import { invalidTime } from '@kinetic/shared/format/forms'
import { formatTimeInput, parseTimeInput, TIME_RULE } from '@kinetic/shared/format/time'
import type { Activity, BestEffortRow, Campaign, Goal, GoalKind, GoalPriority, GoalRecord, TrainingOverview } from '@kinetic/shared/core/types'
import { api } from '../../lib/api'
import { useApi } from '../../lib/useApi'
import { useNotify } from '../Notify'
import { Caption, Field, FilterChip, FormSheet, Select, T, Toggle, useColors } from '../ui'
import { DateField } from '../DateField'
import { LegFields } from './LegFields'

/** Set or edit a goal: a race in a target time, or a new best effort. */
const NO_CAMPAIGN = 'none'

export function GoalSheet({ visible, goal, campaignId = null, campaignSport = null, campaigns, draft, onClose, onSaved }: {
  visible: boolean
  /** The goal to edit, or null for a new one. */
  goal: Goal | null
  /** The campaign a new goal goes in, as a B or C goal. */
  campaignId?: number | null
  /** The sport of that campaign (its A goal's): a goal in it is of that sport. */
  campaignSport?: string | null
  /** Campaigns a B or C goal may join (those whose period holds its date are offered). */
  campaigns?: Campaign[]
  /** Values a new goal starts with; keep the object the same between renders, a new one resets the form. */
  draft?: Partial<GoalForm>
  onClose: () => void
  onSaved: (goal: Goal) => void
}) {
  const notify = useNotify()
  const c = useColors()
  const [form, setForm] = useState<GoalForm>(goalForm(null))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (visible) setForm({ ...goalForm(goal, campaignId, campaignSport), ...(goal ? {} : draft) })
  }, [visible, goal, campaignId, campaignSport, draft])
  // Campaigns a B or C goal may join: those whose period holds its date
  const isoDate = parseDateInput(form.date)?.slice(0, 10) ?? null
  const joinable = campaigns ? joinableCampaigns({ priority: form.priority, date: isoDate, sport: form.sport, campaignId: goal?.campaign_id }, campaigns) : []
  // Without a list (a goal set within a campaign) the campaign stays as given
  const chosenCampaign = !campaigns ? form.campaignId : joinable.some((cp) => String(cp.id) === form.campaignId) ? form.campaignId : ''
  const priorities = allowedPriorities(goal, chosenCampaign ? Number(chosenCampaign) : null)

  // A new distance or sport makes a pace mean another time: the exact time behind it goes
  const set = <K extends keyof GoalForm>(key: K, value: GoalForm[K]) =>
    setForm((f) => ({ ...f, [key]: value, ...(key === 'distance' || key === 'sport' ? { exactSeconds: null } : {}) }))
  const isPr = form.kind === 'pr'
  // A goal in a campaign is of the campaign's sport
  const sports = campaignSport ? goalSportsFor(campaignSport, SPORTS) : SPORTS
  const record = isPr ? form.record : null
  const withLegs = hasLegs(form)
  const meters = record ? null : formMeters(form)
  // A new best effort: the bests to beat (as on the Best Efforts screen), and targets faster than the one picked.
  // A race at one of the proposed distances gets the same suggestions, from the best effort there.
  const racePreset = !isPr && meters !== null && (RACE_PRESETS[form.sport] ?? []).some(([, d]) => d === meters) && isPrDistance(meters, form.sport)
  const suggestsTime = isPr || racePreset
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    visible && suggestsTime ? `/best-efforts?sport=${encodeURIComponent(effortSport(form.sport))}` : null,
  )
  const bests = useMemo(() => (efforts ? bestPerDistance(efforts, form.sport) : effortsError ? new Map() : null), [efforts, effortsError, form.sport])
  const best = meters !== null ? (bests?.get(meters) ?? null) : null
  const targets = best ? bestEffortTargets(best.duration_seconds) : []
  const targetSeconds = form.targetMode === 'time' ? parseTimeInput(form.target) : null
  const chooseTarget = (seconds: number) => setForm((f) => ({ ...f, targetMode: 'time', target: formatTimeInput(seconds), exactSeconds: null }))
  // Or a record to beat: the most climbing, or the longest activity
  const top = (r: GoalRecord) => (visible && isPr ? `/top-activities/${r}?sport=${encodeURIComponent(effortSport(form.sport))}&limit=1` : null)
  const { data: climbs, error: climbsError } = useApi<Activity[]>(top('elevation'))
  const { data: longest, error: longestError } = useApi<Activity[]>(top('distance'))
  const records: Record<GoalRecord, Activity | null> | null =
    (climbs || climbsError) && (longest || longestError) ? { elevation: climbs?.[0] ?? null, distance: longest?.[0] ?? null } : null
  const recordTop = record ? (records?.[record] ?? null) : null
  const recordBest = record && recordTop ? (recordTop[GOAL_RECORD_FIELDS[record]] ?? null) : null
  const recordAmount = record ? parseRecordInput(record, form.amount, form.sport) : null
  const autoName = record
    ? (recordAmount ? recordGoalName(record, recordAmount, form.sport) : null)
    : isPr && meters && targetSeconds
      ? bestEffortName(meters, form.sport, targetSeconds)
      : null

  // A new best effort keeps to what the sport has: its best-effort distances, or a record
  const setKind = (kind: GoalKind) => setForm((f) => (kind === 'pr' ? bestEffortPick({ ...f, kind }, f.sport) : { ...f, kind }))
  const setSport = (sport: string) => setForm((f) => pickSport(f, sport))
  const pickDistance = (d: number) => setForm((f) => ({ ...f, record: null, distance: distanceInput(d, f.sport), exactSeconds: null }))
  const pickRecord = (r: GoalRecord) => setForm((f) => ({ ...f, record: r, amount: f.record === r ? f.amount : '' }))
  const tileStyle = (on: boolean) =>
    ({ width: '31%', flexGrow: 1, gap: 2, padding: 8, borderRadius: 8, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.cardBorder }) as const

  const save = async () => {
    const result = goalPayload({ ...form, campaignId: chosenCampaign })
    if ('error' in result) {
      notify(result.error, 'error')
      return
    }
    setSaving(true)
    try {
      const saved = goal ? await api.patch<Goal>(`/goals/${goal.id}`, result.payload) : await api.post<Goal>('/goals', result.payload)
      onClose()
      onSaved(saved)
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormSheet visible={visible} title={goal ? 'Edit goal' : 'New goal'} onClose={onClose} onSave={save} saveLabel={goal ? 'Save' : 'Set goal'} busy={saving}>
      <Toggle<GoalKind>
        value={form.kind}
        onChange={setKind}
        options={[
          ['race', GOAL_KIND_LABELS.race],
          ['pr', GOAL_KIND_LABELS.pr],
        ]}
      />
      <Field label="Name" placeholder={isPr ? (autoName ?? 'Sub-20 5K') : 'Rotterdam Marathon'} value={form.name} onChangeText={(v) => set('name', v)} />
      {!form.name.trim() && autoName && <Caption>Leave empty for “{autoName}”.</Caption>}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Select
          label="Sport"
          value={form.sport}
          options={sports.map((s): [string, string] => [s, sportLabel(s)])}
          onChange={setSport}
        />
        {isPr || withLegs ? null : (
          <Field
            label={`Distance (${distanceUnit(form.sport)})`}
            keyboardType="decimal-pad"
            value={form.distance}
            onChangeText={(v) => set('distance', v)}
            style={{ flex: 1 }}
          />
        )}
      </View>
      {withLegs && <LegFields form={form} onChange={setForm} />}
      {isPr && (
        <View style={{ gap: 6 }}>
          <T muted style={{ fontWeight: '600' }}>Which best effort to beat?</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(PR_DISTANCES[form.sport] ?? []).map((d) => {
              const on = meters === d
              const b = bests?.get(d)
              return (
                <Pressable
                  key={d}
                  onPress={() => pickDistance(d)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={tileStyle(on)}
                >
                  <T style={{ fontSize: 11, fontWeight: '700' }}>{distanceLabel(d, form.sport)}</T>
                  <T style={{ fontWeight: '700' }}>{!bests ? '…' : b ? formatTimeInput(b.duration_seconds) : '–'}</T>
                  <Caption>{b ? formatPace(d, b.duration_seconds, form.sport) : bests ? 'No effort yet' : ''}</Caption>
                </Pressable>
              )
            })}
            {GOAL_RECORDS.map((r) => {
              const on = record === r
              const best = records?.[r]
              const value = best?.[GOAL_RECORD_FIELDS[r]]
              return (
                <Pressable key={r} onPress={() => pickRecord(r)} accessibilityRole="button" accessibilityState={{ selected: on }} style={tileStyle(on)}>
                  <T style={{ fontSize: 11, fontWeight: '700' }}>{GOAL_RECORD_LABELS[r]}</T>
                  <T style={{ fontWeight: '700' }}>{!records ? '…' : value ? recordAmountText(r, value, form.sport) : '–'}</T>
                  <Caption>{best ? 'In one activity' : records ? 'No activity yet' : ''}</Caption>
                </Pressable>
              )
            })}
          </View>
        </View>
      )}
      {!isPr && RACE_PRESETS[form.sport] && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {RACE_PRESETS[form.sport].map(([label, d]) => (
            <FilterChip
              key={label}
              label={label}
              on={meters === d}
              color={sportColor(form.sport, c.primary)}
              onPress={() => set('distance', distanceInput(d, form.sport))}
            />
          ))}
        </View>
      )}
      {record && (
        <View style={{ gap: 6 }}>
          <Field
            label={`${record === 'elevation' ? 'Target climb' : 'Target distance'} (${recordUnit(record, form.sport)})`}
            keyboardType="decimal-pad"
            value={form.amount}
            onChangeText={(v) => set('amount', v)}
          />
          {records &&
            (recordTop && recordBest ? (
              <>
                <Caption>
                  Your best: {recordAmountText(record, recordBest, form.sport)} in {recordTop.name} on {formatDate(recordTop.date)}. Aim for:
                </Caption>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {recordTargets(record, recordBest, form.sport).map((t) => (
                    <FilterChip
                      key={t.label}
                      label={`${t.label} · ${recordAmountText(record, t.meters, form.sport)}`}
                      on={recordAmount === t.meters}
                      color={sportColor(form.sport, c.primary)}
                      onPress={() => set('amount', recordInput(record, t.meters, form.sport))}
                    />
                  ))}
                </View>
              </>
            ) : (
              <Caption>No {sportLabel(form.sport).toLowerCase()} activity yet: any amount you set is a new best.</Caption>
            ))}
        </View>
      )}
      {!record && (
      <View style={{ gap: 6 }}>
        <Field
          label={form.targetMode === 'pace' ? `Target pace (M:SS ${paceUnit(form.sport)})` : `Target time${isPr ? '' : ' (optional)'}`}
          placeholder={form.targetMode === 'pace' ? 'M:SS' : 'H:MM:SS'}
          value={form.target}
          onChangeText={(v) => setForm((f) => ({ ...f, target: v, exactSeconds: null }))}
          error={invalidTime(form.target) && TIME_RULE}
        />
        {!withLegs && (
          <Toggle<TargetMode>
            value={form.targetMode}
            onChange={(mode) => setForm((f) => switchTargetMode(f, mode))}
            options={[
              ['time', 'Enter a time'],
              ['pace', 'Enter a pace'],
            ]}
          />
        )}
      </View>
      )}
      {suggestsTime && meters !== null && bests && (
        best ? (
          <View style={{ gap: 6 }}>
            <Caption>
              Your best: {formatTimeInput(best.duration_seconds)} ({formatPace(meters, best.duration_seconds, form.sport)}) on {formatDate(best.date)}. Aim for:
            </Caption>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {targets.map((t) => (
                <FilterChip
                  key={t.label}
                  label={`${t.label} · ${formatTimeInput(t.seconds)}`}
                  on={targetSeconds === t.seconds}
                  color={sportColor(form.sport, c.primary)}
                  onPress={() => chooseTarget(t.seconds)}
                />
              ))}
            </View>
          </View>
        ) : (
          <Caption>No {distanceLabel(meters, form.sport)} best effort yet{isPr ? ': any time you set is a new best' : ' to suggest a time from'}.</Caption>
        )
      )}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
        <DateField
          label={isPr ? 'Deadline' : 'Race date'}
          value={form.date}
          onChange={(v) => set('date', v)}
          style={{ flex: 1 }}
        />
        {priorities.length === 1 ? (
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <T style={{ fontWeight: '600' }}>{PRIORITY_LABELS[form.priority]}</T>
            <Caption>The goal its campaign trains for</Caption>
          </View>
        ) : (
          <Select
            label="Priority"
            value={form.priority}
            options={priorities.map((p): [GoalPriority, string] => [p, PRIORITY_LABELS[p]])}
            onChange={(p) => set('priority', p)}
          />
        )}
      </View>
      {!isPr && <Field label="Location (optional)" value={form.location} onChangeText={(v) => set('location', v)} />}
      {campaigns && form.priority !== 'A' && (
        joinable.length ? (
          <>
            <Select
              label="Campaign"
              value={chosenCampaign || NO_CAMPAIGN}
              options={[[NO_CAMPAIGN, 'No campaign'], ...joinable.map((cp): [string, string] => [String(cp.id), cp.name])]}
              onChange={(id) => set('campaignId', id === NO_CAMPAIGN ? '' : id)}
            />
            <Caption>A B or C goal can join a campaign of its sport whose period holds its date; a swim, ride or run also one for a triathlon or duathlon.</Caption>
          </>
        ) : (
          <Caption>No campaign runs on this date. A campaign starts from its A goal.</Caption>
        )
      )}
      <Field label="Notes" value={form.notes} onChangeText={(v) => set('notes', v)} multiline />
    </FormSheet>
  )
}


/**
 * Lengths to choose from for a campaign (when `active`) towards `main`, from the training so far;
 * loading while the training of a dated running race or PR is fetched.
 */
function useCampaignLength(active: boolean, main: Goal | null): { length: CampaignLength | null; loading: boolean } {
  const tailored = active && !!main?.date && canSuggest(main)
  const { data: overview, error: overviewError } = useApi<TrainingOverview>(tailored ? '/training' : null)
  const effortsPath = tailored ? `/best-efforts?sport=${encodeURIComponent(effortSport(main!.sport))}` : null
  const { data: efforts, error } = useApi<BestEffortRow[]>(effortsPath)
  const loading = tailored && ((!overview && !overviewError) || (!efforts && !error))
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const length = useMemo(() => {
    if (!active || loading) return null
    if (!tailored) return suggestCampaignLength(main, [])
    const method = methodFor(main!, overview?.activities ?? [], efforts ?? [], choice)
    return suggestCampaignLength(main, overview?.activities ?? [], { efforts: efforts ?? [], maxHr: overview?.thresholds.max_hr ?? null, method, tanda })
  }, [active, loading, tailored, main, overview, efforts, choice, tanda])
  return { length, loading }
}

/** Start a campaign towards a goal, or edit one: its period and its name ("Road to …" by default). */
export function CampaignSheet({ visible, campaign, goal = null, onClose, onSaved }: {
  visible: boolean
  /** The campaign to edit, or null for a new one. */
  campaign: Campaign | null
  /** The goal a new campaign is made for: it becomes the campaign's A goal. */
  goal?: Goal | null
  onClose: () => void
  onSaved: (campaign: Campaign) => void
}) {
  const notify = useNotify()
  const c = useColors()
  const [form, setForm] = useState<CampaignForm>(campaignForm(null))
  // A new campaign's dates follow its main goal until they are changed by hand
  const [datesTouched, setDatesTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  // The length picked from the suggestions
  const [pick, setPick] = useState<Pick<LengthChoice, 'key' | 'weeks'> | null>(null)
  // The first day picked by hand instead
  const [own, setOwn] = useState(false)

  useEffect(() => {
    if (!visible) return
    const f = campaignForm(campaign, goal)
    // A campaign ends on its A goal's date
    const goalDay = (campaign ? mainGoal(campaign.goals) : goal)?.date
    setForm(goalDay ? { ...f, end: formatDate(goalDay) } : f)
    setDatesTouched(!!campaign)
    setPick(null)
    setOwn(false)
  }, [visible, campaign, goal])

  const main = campaign ? mainGoal(campaign.goals) : goal
  const { length, loading: lengthLoading } = useCampaignLength(visible, main)
  // Until the dates are changed by hand, they follow the length picked
  const pickedChoice = length ? pickedLength(length, pick) : null
  const pickedStart = pickedChoice ? formatDate(pickedChoice.start) : null
  const pickedEnd = pickedChoice ? formatDate(pickedChoice.end) : null
  useEffect(() => {
    if (pickedStart && pickedEnd && !datesTouched) setForm((f) => ({ ...f, start: pickedStart, end: pickedEnd }))
  }, [pickedStart, pickedEnd, datesTouched])
  const chooseLength = (choice: LengthChoice) => {
    setPick({ key: choice.key, weeks: choice.weeks })
    setDatesTouched(false)
    setOwn(false)
  }
  const chooseOwn = () => {
    setOwn(true)
    setDatesTouched(true)
  }
  const matching = length?.choices.find((x) => formatDate(x.start) === form.start && formatDate(x.end) === form.end) ?? null
  // Dates of none of the lengths (an existing campaign's, or typed in) are the own pick
  const ownOn = own || (!!length && !matching)
  const shown = ownOn ? null : matching
  const ownWeeks = formWeeks(form.start, form.end)
  // The date fields, while picking by hand or without lengths to pick from
  const showDates = !lengthLoading && (ownOn || !length)
  const cardStyle = (on: boolean) => ({ width: '48%' as const, flexGrow: 1, gap: 2, padding: 8, borderRadius: 8, borderWidth: on ? 2 : 1, borderColor: on ? c.primary : c.cardBorder })
  const verdictColor = (v: ProjectionVerdict | null) => (v === 'on_track' ? c.positive : v === 'stretch' ? '#d97706' : c.negative)

  const setDate = (key: 'start' | 'end') => (value: string) => {
    setDatesTouched(true)
    setForm((f) => ({ ...f, [key]: value }))
  }

  const save = async () => {
    const result = campaignPayload(form)
    if ('error' in result) {
      notify(result.error, 'error')
      return
    }
    setSaving(true)
    try {
      const saved = campaign
        ? await api.patch<Campaign>(`/campaigns/${campaign.id}`, { ...result.payload, name: result.payload.name ?? (main ? roadToName(main) : campaign.name) })
        : await api.post<Campaign>('/campaigns', result.payload)
      onClose()
      onSaved(saved)
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormSheet
      visible={visible}
      title={campaign ? 'Edit campaign' : 'New campaign'}
      onClose={onClose}
      onSave={save}
      saveLabel={campaign ? 'Save' : 'Start'}
      busy={saving}
    >
      {main && (
        <Caption>
          Towards {main.name}
          {goalSummary(main) ? ` · ${goalSummary(main)}` : ''}
        </Caption>
      )}
      <Field
        label="Name"
        placeholder={main ? roadToName(main) : 'Base building'}
        value={form.name}
        onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
      />
      {!form.name.trim() && main && <Caption>Leave empty for “{roadToName(main)}”.</Caption>}
      <View style={{ gap: 6 }}>
        <T muted style={{ fontWeight: '600' }}>How long?</T>
        {lengthLoading || !length ? (
          <Caption>{lengthLoading ? 'Working out how long to train…' : `${main?.kind === 'pr' ? 'The deadline' : 'Race day'} of ${main?.name ?? 'this goal'} has passed.`}</Caption>
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {length.choices.map((x) => {
                const on = shown?.weeks === x.weeks
                return (
                  <Pressable
                    key={x.weeks}
                    onPress={() => chooseLength(x)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={cardStyle(on)}
                  >
                    <T style={{ fontSize: 11, fontWeight: '700' }}>{x.label}</T>
                    <T style={{ fontWeight: '700' }}>{x.weeks} weeks</T>
                    <Caption>{formatDate(x.start).slice(0, 5)} – {formatDate(x.end).slice(0, 5)}</Caption>
                    {x.schemes && main?.target_seconds ? (
                      <T style={{ fontSize: 11, color: verdictColor(x.schemes.committed.verdict) }}>{chanceRangeText(x.schemes)} chance</T>
                    ) : null}
                  </Pressable>
                )
              })}
              <Pressable onPress={chooseOwn} accessibilityRole="button" accessibilityState={{ selected: ownOn }} style={cardStyle(ownOn)}>
                <T style={{ fontSize: 11, fontWeight: '700' }}>{OWN_LENGTH_LABEL}</T>
                <T style={{ fontWeight: '700' }}>{ownOn && ownWeeks ? `${ownWeeks} weeks` : 'Pick a day'}</T>
                <Caption>Choose the first day</Caption>
              </Pressable>
            </View>
            {!ownOn && <Caption>{shown && shown.key !== 'suggested' ? shown.text : length.reason}</Caption>}
          </>
        )}
      </View>
      {showDates && (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <DateField label="First day" value={form.start} onChange={setDate('start')} style={{ flex: 1 }} />
          {main?.date ? (
            <View style={{ flex: 1 }}>
              <Caption>Until {goalDayText(main)}, {formatDate(main.date)}</Caption>
            </View>
          ) : (
            <DateField label="Last day" value={form.end} onChange={setDate('end')} style={{ flex: 1 }} />
          )}
        </View>
      )}
      <Field label="Notes" value={form.notes} onChangeText={(v) => setForm((f) => ({ ...f, notes: v }))} multiline />
    </FormSheet>
  )
}

/** Ask before deleting a goal or campaign, then do it. */
/** Link a B or C goal without a campaign, dated within its period, to a campaign. */
export function LinkGoalSheet({ visible, campaign, goals, onClose, onLinked }: {
  visible: boolean
  campaign: Campaign
  /** Every goal; those without a campaign are offered. */
  goals: Goal[]
  onClose: () => void
  onLinked: () => void
}) {
  const notify = useNotify()
  const c = useColors()
  const free = goals.filter(
    (g) =>
      g.campaign_id === null &&
      (g.status === 'upcoming' || g.status === 'awaiting') &&
      joinableCampaigns({ priority: g.priority, date: g.date, sport: g.sport }, [campaign]).length > 0,
  )
  const link = async (g: Goal) => {
    try {
      await api.patch(`/goals/${g.id}`, { campaign_id: campaign.id })
      onClose()
      onLinked()
    } catch (error) {
      notify(`Failed to add the goal: ${(error as Error).message}`, 'error')
    }
  }
  return (
    <FormSheet visible={visible} title="Add an existing goal" onClose={onClose}>
      <Caption>
        B and C goals of a sport it trains, without a campaign and dated within {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)}, can join {campaign.name}: a race on
        the way, or a record to chase.
      </Caption>
      {free.length ? (
        free.map((g) => (
          <Pressable
            key={g.id}
            onPress={() => link(g)}
            accessibilityRole="button"
            accessibilityLabel={`Link ${g.name}`}
            style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: c.cardBorder }}
          >
            <T style={{ fontWeight: '600' }}>
              {g.name}
              {` (${g.priority})`}
            </T>
            <Caption>{goalSummary(g) || sportLabel(g.sport)}</Caption>
          </Pressable>
        ))
      ) : (
        <Caption>No B or C goal without a campaign falls in this period. Add a new goal instead.</Caption>
      )}
    </FormSheet>
  )
}

export function confirmRemove(title: string, text: string, remove: () => Promise<void>) {
  Alert.alert(title, text, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => void remove() },
  ])
}
