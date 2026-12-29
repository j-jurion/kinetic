import { useEffect, useMemo, useState } from 'react'
import { Button, Chip, Dialog, DialogContent, InputAdornment, List, ListItemButton, ListItemText, MenuItem, TextField } from '@mui/material'
import { api, qs } from '../lib/api'
import { DateField } from './DateField'
import { SPORTS, distanceLabel, formatDate, formatPace, parseDateInput, sportLabel } from '@kinetic/shared/format/format'
import { OWN_LENGTH_LABEL, chanceRangeText, formWeeks, pickedLength, suggestCampaignLength } from '@kinetic/shared/goals/campaignSchemes'
import { methodFor } from '@kinetic/shared/goals/predictionMethods'
import { usePredictionChoice, useTandaEffect } from './MethodPicker'
import type { CampaignLength, LengthChoice } from '@kinetic/shared/goals/campaignSchemes'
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
  recordAmountText,
  recordGoalName,
  recordInput,
  recordTargets,
  recordUnit,
  parseRecordInput,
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
import { Toggle } from './ChartCard'
import { useNotify } from './Notify'
import { LegFields } from './goals/LegFields'

const DIALOG_SX = { p: 2, width: 'min(600px, calc(100vw - 32px))', minWidth: { sm: 480 } }

interface GoalDialogProps {
  open: boolean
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
}

/** The best efforts of a sport's group (as on the Best Efforts page), while `active`; null while loading. */
function useBestEfforts(active: boolean, sport: string): BestEffortRow[] | null {
  const group = effortSport(sport)
  const [efforts, setEfforts] = useState<{ group: string; rows: BestEffortRow[] } | null>(null)
  useEffect(() => {
    if (!active || efforts?.group === group) return
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport: group })}`)
      .then((rows) => setEfforts({ group, rows }))
      .catch(() => setEfforts({ group, rows: [] }))
  }, [active, group, efforts])
  return efforts?.group === group ? efforts.rows : null
}

type Records = Record<GoalRecord, Activity | null>

/** The activity with the most climbing and the longest activity of a sport's group, while `active`; null while loading. */
function useRecords(active: boolean, sport: string): Records | null {
  const group = effortSport(sport)
  const [records, setRecords] = useState<{ group: string; best: Records } | null>(null)
  useEffect(() => {
    if (!active || records?.group === group) return
    const top = (record: GoalRecord) =>
      api
        .get<Activity[]>(`/top-activities/${record}${qs({ sport: group, limit: 1 })}`)
        .then((rows) => rows[0] ?? null)
        .catch(() => null)
    Promise.all(GOAL_RECORDS.map(top)).then(([elevation, distance]) => setRecords({ group, best: { elevation, distance } }))
  }, [active, group, records])
  return records?.group === group ? records.best : null
}

/** Set or edit a goal: a race in a target time, or a new best effort. */
export function GoalDialog({ open, goal, campaignId = null, campaignSport = null, campaigns, draft, onClose, onSaved }: GoalDialogProps) {
  const notify = useNotify()
  const [form, setForm] = useState<GoalForm>(goalForm(null))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) setForm({ ...goalForm(goal, campaignId, campaignSport), ...(goal ? {} : draft) })
  }, [open, goal, campaignId, campaignSport, draft])

  // A new distance or sport makes a pace mean another time: the exact time behind it goes
  const set = <K extends keyof GoalForm>(key: K, value: GoalForm[K]) =>
    setForm((f) => ({ ...f, [key]: value, ...(key === 'distance' || key === 'sport' ? { exactSeconds: null } : {}) }))
  const isPr = form.kind === 'pr'
  // A goal in a campaign is of the campaign's sport
  const sports = campaignSport ? goalSportsFor(campaignSport, SPORTS) : SPORTS
  const record = isPr ? form.record : null
  const withLegs = hasLegs(form)
  const meters = record ? null : formMeters(form)
  const targetInvalid = invalidTime(form.target)
  // Campaigns a B or C goal may join: those whose period holds its date
  const isoDate = parseDateInput(form.date)?.slice(0, 10) ?? null
  const joinable = campaigns ? joinableCampaigns({ priority: form.priority, date: isoDate, sport: form.sport, campaignId: goal?.campaign_id }, campaigns) : []
  // Without a list (a goal set within a campaign) the campaign stays as given
  const chosenCampaign = !campaigns ? form.campaignId : joinable.some((c) => String(c.id) === form.campaignId) ? form.campaignId : ''
  const priorities = allowedPriorities(goal, chosenCampaign ? Number(chosenCampaign) : null)
  // A new best effort: the bests to beat, and targets faster than the one picked
  // A race at one of the proposed distances gets the same suggestions, from the best effort there
  const racePreset = !isPr && meters !== null && (RACE_PRESETS[form.sport] ?? []).some(([, d]) => d === meters) && isPrDistance(meters, form.sport)
  const suggestsTime = isPr || racePreset
  const efforts = useBestEfforts(open && suggestsTime, form.sport)
  const bests = useMemo(() => (efforts ? bestPerDistance(efforts, form.sport) : null), [efforts, form.sport])
  const best = meters !== null ? (bests?.get(meters) ?? null) : null
  const targets = best ? bestEffortTargets(best.duration_seconds) : []
  const targetSeconds = form.targetMode === 'time' ? parseTimeInput(form.target) : null
  const chooseTarget = (seconds: number) => setForm((f) => ({ ...f, targetMode: 'time', target: formatTimeInput(seconds), exactSeconds: null }))
  // Or a record to beat: the most climbing, or the longest activity
  const records = useRecords(open && isPr, form.sport)
  const recordBest = record && records?.[record] ? (records[record]![GOAL_RECORD_FIELDS[record]] ?? null) : null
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

  const save = async () => {
    const result = goalPayload({ ...form, campaignId: chosenCampaign })
    if ('error' in result) {
      notify(result.error, 'error')
      return
    }
    setSaving(true)
    try {
      const saved = goal
        ? await api.patch<Goal>(`/goals/${goal.id}`, result.payload)
        : await api.post<Goal>('/goals', result.payload)
      onClose()
      onSaved(saved)
    } catch (error) {
      notify(`Failed to save: ${(error as Error).message}`, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth={false}>
      <DialogContent className="column gap-4" sx={DIALOG_SX}>
        <div className="row items-center justify-between w-full">
          <div className="text-h6">{goal ? 'Edit goal' : 'New goal'}</div>
          <Toggle<GoalKind>
            label="Kind of goal"
            value={form.kind}
            onChange={setKind}
            options={[
              ['race', GOAL_KIND_LABELS.race],
              ['pr', GOAL_KIND_LABELS.pr],
            ]}
          />
        </div>
        <TextField
          label="Name"
          placeholder={isPr ? autoName || 'Sub-20 5K' : 'Rotterdam Marathon'}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          helperText={!form.name.trim() && autoName ? `Leave empty for “${autoName}”` : undefined}
          className="w-full"
          autoFocus
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <div className="row no-wrap w-full gap-3">
          <TextField select label="Sport" value={form.sport} onChange={(e) => setSport(e.target.value)} className="flex-1">
            {sports.map((s) => (
              <MenuItem key={s} value={s}>
                {sportLabel(s)}
              </MenuItem>
            ))}
          </TextField>
          {isPr || withLegs ? null : (
            <TextField
              label="Distance"
              value={form.distance}
              onChange={(e) => set('distance', e.target.value)}
              className="flex-1"
              slotProps={{
                input: { endAdornment: <InputAdornment position="end">{distanceUnit(form.sport)}</InputAdornment> },
                htmlInput: { inputMode: 'decimal' },
              }}
            />
          )}
        </div>
        {withLegs && <LegFields form={form} onChange={setForm} />}
        {isPr && (
          <div className="column gap-1 w-full">
            <div className="text-caption text-grey-6">Which best effort to beat?</div>
            <div className="campaign-lengths">
              {(PR_DISTANCES[form.sport] ?? []).map((d) => {
                const on = meters === d
                const b = bests?.get(d)
                return (
                  <button
                    key={d}
                    type="button"
                    className={`campaign-length ${on ? 'campaign-length--on' : ''}`}
                    aria-pressed={on}
                    onClick={() => pickDistance(d)}
                  >
                    <span className="text-caption text-weight-bold">{distanceLabel(d, form.sport)}</span>
                    <span className="text-weight-bold">{!bests ? '…' : b ? formatTimeInput(b.duration_seconds) : '–'}</span>
                    <span className="text-caption text-grey-6">{b ? formatPace(d, b.duration_seconds, form.sport) : bests ? 'No effort yet' : ''}</span>
                  </button>
                )
              })}
              {GOAL_RECORDS.map((r) => {
                const on = record === r
                const top = records?.[r]
                const value = top?.[GOAL_RECORD_FIELDS[r]]
                return (
                  <button
                    key={r}
                    type="button"
                    className={`campaign-length ${on ? 'campaign-length--on' : ''}`}
                    aria-pressed={on}
                    onClick={() => pickRecord(r)}
                  >
                    <span className="text-caption text-weight-bold">{GOAL_RECORD_LABELS[r]}</span>
                    <span className="text-weight-bold">{!records ? '…' : value ? recordAmountText(r, value, form.sport) : '–'}</span>
                    <span className="text-caption text-grey-6">{top ? 'In one activity' : records ? 'No activity yet' : ''}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {!isPr && RACE_PRESETS[form.sport] && (
          <div className="row gap-2 w-full" style={{ marginTop: -8 }}>
            {RACE_PRESETS[form.sport].map(([label, d]) => (
              <Chip
                key={label}
                label={label}
                size="small"
                variant={meters === d ? 'filled' : 'outlined'}
                color={meters === d ? 'primary' : 'default'}
                onClick={() => set('distance', distanceInput(d, form.sport))}
              />
            ))}
          </div>
        )}
        {record && (
          <div className="column gap-1 w-full">
            <TextField
              label={record === 'elevation' ? 'Target climb' : 'Target distance'}
              value={form.amount}
              onChange={(e) => set('amount', e.target.value)}
              className="w-full"
              slotProps={{
                input: { endAdornment: <InputAdornment position="end">{recordUnit(record, form.sport)}</InputAdornment> },
                htmlInput: { inputMode: 'decimal' },
              }}
            />
            {records &&
              (recordBest ? (
                <>
                  <div className="text-caption text-grey-6">
                    Your best: {recordAmountText(record, recordBest, form.sport)} in {records[record]!.name} on {formatDate(records[record]!.date)}. Aim for:
                  </div>
                  <div className="row gap-2 w-full">
                    {recordTargets(record, recordBest, form.sport).map((t) => {
                      const on = recordAmount === t.meters
                      return (
                        <Chip
                          key={t.label}
                          size="small"
                          label={`${t.label} · ${recordAmountText(record, t.meters, form.sport)}`}
                          variant={on ? 'filled' : 'outlined'}
                          color={on ? 'primary' : 'default'}
                          onClick={() => set('amount', recordInput(record, t.meters, form.sport))}
                        />
                      )
                    })}
                  </div>
                </>
              ) : (
                <div className="text-caption text-grey-6">No {sportLabel(form.sport).toLowerCase()} activity yet: any amount you set is a new best.</div>
              ))}
          </div>
        )}
        <div className="row no-wrap w-full gap-3 items-start" style={record ? { display: 'none' } : undefined}>
          <TextField
            label={form.targetMode === 'pace' ? 'Target pace' : `Target time${isPr ? '' : ' (optional)'}`}
            placeholder={form.targetMode === 'pace' ? 'M:SS' : 'H:MM:SS'}
            value={form.target}
            onChange={(e) => setForm((f) => ({ ...f, target: e.target.value, exactSeconds: null }))}
            error={targetInvalid}
            helperText={targetInvalid ? TIME_RULE : undefined}
            className="flex-1"
            slotProps={{
              input:
                form.targetMode === 'pace'
                  ? { endAdornment: <InputAdornment position="end">{paceUnit(form.sport)}</InputAdornment> }
                  : undefined,
            }}
          />
          <div style={withLegs ? { display: 'none' } : { paddingTop: 8 }}>
            <Toggle<TargetMode>
              label="Enter the target as"
              value={form.targetMode}
              onChange={(mode) => setForm((f) => switchTargetMode(f, mode))}
              options={[
                ['time', 'Time'],
                ['pace', 'Pace'],
              ]}
            />
          </div>
        </div>
        {suggestsTime && meters !== null && bests && (
          <div className="column gap-1 w-full" style={{ marginTop: -8 }}>
            {best ? (
              <>
                <div className="text-caption text-grey-6">
                  Your best: {formatTimeInput(best.duration_seconds)} ({formatPace(meters, best.duration_seconds, form.sport)}) on {formatDate(best.date)}. Aim for:
                </div>
                <div className="row gap-2 w-full">
                  {targets.map((t) => {
                    const on = targetSeconds === t.seconds
                    return (
                      <Chip
                        key={t.label}
                        size="small"
                        label={`${t.label} · ${formatTimeInput(t.seconds)} · ${formatPace(meters, t.seconds, form.sport)}`}
                        variant={on ? 'filled' : 'outlined'}
                        color={on ? 'primary' : 'default'}
                        onClick={() => chooseTarget(t.seconds)}
                      />
                    )
                  })}
                </div>
              </>
            ) : (
              <div className="text-caption text-grey-6">No {distanceLabel(meters, form.sport)} best effort yet{isPr ? ': any time you set is a new best' : ' to suggest a time from'}.</div>
            )}
          </div>
        )}
        <div className="row no-wrap w-full gap-3">
          <DateField
            label={isPr ? 'Deadline' : 'Race date'}
            value={form.date}
            onChange={(v) => set('date', v)}
            className="flex-1"
          />
          <TextField
            select
            label="Priority"
            value={form.priority}
            onChange={(e) => set('priority', e.target.value as GoalPriority)}
            className="flex-1"
            disabled={priorities.length === 1}
            helperText={priorities.length === 1 ? 'The goal its campaign trains for' : form.campaignId ? 'Its campaign trains for its A goal' : undefined}
          >
            {priorities.map((p) => (
              <MenuItem key={p} value={p}>
                {PRIORITY_LABELS[p]}
              </MenuItem>
            ))}
          </TextField>
        </div>
        {!isPr && (
          <TextField label="Location (optional)" value={form.location} onChange={(e) => set('location', e.target.value)} className="w-full" />
        )}
        {campaigns && form.priority !== 'A' && (
          <TextField
            select
            label="Campaign"
            value={chosenCampaign}
            onChange={(e) => set('campaignId', e.target.value)}
            className="w-full"
            disabled={!joinable.length}
            helperText={
              joinable.length
                ? 'A B or C goal can join a campaign of its sport whose period holds its date; a swim, ride or run also one for a triathlon or duathlon.'
                : 'No campaign runs on this date. A campaign starts from its A goal.'
            }
            slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          >
            <MenuItem value="">No campaign</MenuItem>
            {joinable.map((c) => (
              <MenuItem key={c.id} value={String(c.id)}>
                {c.name} · {formatDate(c.start_date)} – {formatDate(c.end_date)}
              </MenuItem>
            ))}
          </TextField>
        )}
        <TextField label="Notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} multiline minRows={2} className="w-full" />
        <div className="row justify-end gap-2 w-full">
          <Button color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            {goal ? 'Save' : 'Set goal'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

interface CampaignDialogProps {
  open: boolean
  /** The campaign to edit, or null for a new one. */
  campaign: Campaign | null
  /** The goal a new campaign is made for: it becomes the campaign's A goal. */
  goal?: Goal | null
  onClose: () => void
  onSaved: (campaign: Campaign) => void
}

/**
 * Lengths to choose from for a campaign (when `active`) towards `main`, from the training so far;
 * loading while the training of a dated running race or PR is fetched.
 */
function useCampaignLength(active: boolean, main: Goal | null): { length: CampaignLength | null; loading: boolean } {
  const tailored = active && !!main?.date && canSuggest(main)
  const sport = tailored ? effortSport(main!.sport) : null
  const [overview, setOverview] = useState<TrainingOverview | null>(null)
  const [efforts, setEfforts] = useState<{ sport: string; rows: BestEffortRow[] } | null>(null)
  useEffect(() => {
    if (!tailored || overview) return
    api
      .get<TrainingOverview>('/training')
      .then(setOverview)
      .catch(() => setOverview({ activities: [], thresholds: { max_hr: null } } as unknown as TrainingOverview))
  }, [tailored, overview])
  useEffect(() => {
    if (!sport || efforts?.sport === sport) return
    api
      .get<BestEffortRow[]>(`/best-efforts${qs({ sport })}`)
      .then((rows) => setEfforts({ sport, rows }))
      .catch(() => setEfforts({ sport, rows: [] }))
  }, [sport, efforts])
  const loading = tailored && (!overview || efforts?.sport !== sport)
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const length = useMemo(() => {
    if (!active || loading) return null
    if (!tailored) return suggestCampaignLength(main, [])
    const method = methodFor(main!, overview!.activities, efforts!.rows, choice)
    return suggestCampaignLength(main, overview!.activities, { efforts: efforts!.rows, maxHr: overview!.thresholds.max_hr, method, tanda })
  }, [active, loading, tailored, main, overview, efforts, choice, tanda])
  return { length, loading }
}

/** Start a campaign towards a goal, or edit one: its period and its name ("Road to …" by default). */
export function CampaignDialog({ open, campaign, goal = null, onClose, onSaved }: CampaignDialogProps) {
  const notify = useNotify()
  const [form, setForm] = useState<CampaignForm>(campaignForm(null))
  // A new campaign's dates follow its main goal until they are changed by hand
  const [datesTouched, setDatesTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  // The length picked from the suggestions
  const [pick, setPick] = useState<Pick<LengthChoice, 'key' | 'weeks'> | null>(null)
  // The first day picked by hand instead
  const [own, setOwn] = useState(false)

  useEffect(() => {
    if (!open) return
    const f = campaignForm(campaign, goal)
    // A campaign ends on its A goal's date
    const goalDay = (campaign ? mainGoal(campaign.goals) : goal)?.date
    setForm(goalDay ? { ...f, end: formatDate(goalDay) } : f)
    setDatesTouched(!!campaign)
    setPick(null)
    setOwn(false)
  }, [open, campaign, goal])

  const main = campaign ? mainGoal(campaign.goals) : goal
  const { length, loading: lengthLoading } = useCampaignLength(open, main)
  // The length picked; until the dates are changed by hand, they follow it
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
  const matching = length?.choices.find((c) => formatDate(c.start) === form.start && formatDate(c.end) === form.end) ?? null
  // Dates of none of the lengths (an existing campaign's, or typed in) are the own pick
  const ownOn = own || (!!length && !matching)
  const shown = ownOn ? null : matching
  const ownWeeks = formWeeks(form.start, form.end)
  // The date fields, while picking by hand or without lengths to pick from
  const showDates = !lengthLoading && (ownOn || !length)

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
    <Dialog open={open} onClose={onClose} maxWidth={false}>
      <DialogContent className="column gap-4" sx={DIALOG_SX}>
        <div className="column gap-0 w-full">
          <div className="text-h6">{campaign ? 'Edit campaign' : 'New campaign'}</div>
          {main && (
            <div className="text-body2 text-grey-6">
              Towards <span className="text-weight-medium">{main.name}</span>
              {goalSummary(main) ? ` · ${goalSummary(main)}` : ''}
            </div>
          )}
        </div>
        <TextField
          label="Name"
          placeholder={main ? roadToName(main) : 'Base building'}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          helperText={!form.name.trim() && main ? `Leave empty for “${roadToName(main)}”` : undefined}
          className="w-full"
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <div className="column gap-1 w-full">
          <div className="text-caption text-grey-6">How long?</div>
          {lengthLoading || !length ? (
            <div className="text-body2 text-grey-6">{lengthLoading ? 'Working out how long to train…' : `${main?.kind === 'pr' ? 'The deadline' : 'Race day'} of ${main?.name ?? 'this goal'} has passed.`}</div>
          ) : (
            <>
              <div className="campaign-lengths">
                {length.choices.map((c) => {
                  const on = shown?.weeks === c.weeks
                  return (
                    <button
                      key={c.weeks}
                      type="button"
                      className={`campaign-length ${on ? 'campaign-length--on' : ''}`}
                      aria-pressed={on}
                      onClick={() => chooseLength(c)}
                    >
                      <span className="text-caption text-weight-bold">{c.label}</span>
                      <span className="text-weight-bold">{c.weeks} weeks</span>
                      <span className="text-caption text-grey-6">
                        {formatDate(c.start).slice(0, 5)} – {formatDate(c.end).slice(0, 5)}
                      </span>
                      {c.schemes && main?.target_seconds ? (
                        <span
                          className={`text-caption campaign-length-verdict--${c.schemes.committed.verdict}`}
                          title="Chance of the target, from the Steady to the Ambitious scheme"
                        >
                          {chanceRangeText(c.schemes)} chance
                        </span>
                      ) : null}
                    </button>
                  )
                })}
                <button
                  type="button"
                  className={`campaign-length ${ownOn ? 'campaign-length--on' : ''}`}
                  aria-pressed={ownOn}
                  onClick={chooseOwn}
                >
                  <span className="text-caption text-weight-bold">{OWN_LENGTH_LABEL}</span>
                  <span className="text-weight-bold">{ownOn && ownWeeks ? `${ownWeeks} weeks` : 'Pick a day'}</span>
                  <span className="text-caption text-grey-6">Choose the first day</span>
                </button>
              </div>
              {!ownOn && <div className="text-caption text-grey-6">{shown && shown.key !== 'suggested' ? shown.text : length.reason}</div>}
            </>
          )}
        </div>
        {showDates && (
          <div className="row no-wrap w-full gap-3 items-center">
            <DateField label="First day" value={form.start} onChange={setDate('start')} className="flex-1" />
            {main?.date ? (
              <div className="text-body2 text-grey-6 flex-1">Until {goalDayText(main)}, {formatDate(main.date)}</div>
            ) : (
              <DateField label="Last day" value={form.end} onChange={setDate('end')} className="flex-1" />
            )}
          </div>
        )}
        <TextField label="Notes" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} multiline minRows={2} className="w-full" />
        <div className="row justify-end gap-2 w-full">
          <Button color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" onClick={save} disabled={saving}>
            {campaign ? 'Save' : 'Start campaign'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Link a B or C goal without a campaign, dated within its period, to a campaign. */
export function LinkGoalDialog({
  open,
  campaign,
  goals,
  onClose,
  onLinked,
}: {
  open: boolean
  campaign: Campaign
  /** Every goal; those without a campaign are offered. */
  goals: Goal[]
  onClose: () => void
  onLinked: () => void
}) {
  const notify = useNotify()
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
    <Dialog open={open} onClose={onClose} maxWidth={false}>
      <DialogContent className="column gap-2" sx={DIALOG_SX}>
        <div className="text-h6">Add an existing goal</div>
        <div className="text-body2 text-grey-6">
          B and C goals of a sport it trains, without a campaign and dated within {formatDate(campaign.start_date)} – {formatDate(campaign.end_date)}, can join{' '}
          {campaign.name}: a race on the way, or a record to chase.
        </div>
        {free.length ? (
          <List dense className="w-full">
            {free.map((g) => (
              <ListItemButton key={g.id} onClick={() => link(g)}>
                <ListItemText
                  primary={`${g.name} (${g.priority})`}
                  secondary={goalSummary(g) || sportLabel(g.sport)}
                />
              </ListItemButton>
            ))}
          </List>
        ) : (
          <div className="text-body2 text-grey-6">No B or C goal without a campaign falls in this period. Add a new goal instead.</div>
        )}
        <div className="row justify-end w-full">
          <Button color="inherit" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Confirm deleting a goal or campaign. */
export function ConfirmDialog({
  title,
  text,
  action = 'Delete',
  onClose,
  onConfirm,
}: {
  title: string | null
  text: string
  action?: string
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <Dialog open={!!title} onClose={onClose}>
      <DialogContent className="column gap-2" sx={{ p: 2 }}>
        <div className="text-h6">{title}</div>
        <div className="text-grey-6">{text}</div>
        <div className="row justify-end gap-2 q-mt-md w-full">
          <Button color="inherit" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="contained" color="error" onClick={onConfirm}>
            {action}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
