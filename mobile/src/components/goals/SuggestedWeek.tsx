// This week's suggested running sessions on the campaign screen, ticked off by the runs done.
// The same as web/src/components/goals/SuggestedWeek.tsx.
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
import { formatDate } from '@kinetic/shared/format'
import { canPredict, effortSport, predictToday } from '@kinetic/shared/campaignTools'
import { HARD_SESSIONS, kmText, paceSourceText, suggestedWeek } from '@kinetic/shared/suggestedWeek'
import type { SuggestedSession } from '@kinetic/shared/suggestedWeek'
import { addDays } from '@kinetic/shared/training'
import type { BestEffortRow, CampaignDetail, Goal, TrainingOverview } from '@kinetic/shared/types'
import { Icon } from '../Icon'
import { Caption, Card, SectionHeading, T, useColors } from '../ui'
import { useApi } from '../../lib/useApi'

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
  const c = useColors()
  // Without a target the paces come from the predicted finish time
  const wantsPrediction = !!main && !main.target_seconds && canPredict(main)
  const { data: overview } = useApi<TrainingOverview>('/training')
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    wantsPrediction ? `/best-efforts?sport=${encodeURIComponent(effortSport(main!.sport))}` : null,
  )
  const week = useMemo(() => {
    if (!overview || (wantsPrediction && !efforts && !effortsError)) return null
    const predicted = wantsPrediction && efforts ? predictToday(main!, efforts, new Date(), overview.activities)?.seconds : null
    const excludedIds = new Set(campaign.activities.filter((a) => a.excluded).map((a) => a.id))
    return suggestedWeek(campaign, main, overview.activities, { predictedSeconds: predicted, excludedIds })
  }, [overview, efforts, effortsError, wantsPrediction, campaign, main])

  if (!week) return null
  if (week.kind === 'none') {
    return (
      <>
        <SectionHeading icon="event_note" title="This week" />
        <Card>
          <T muted>{week.reason}</T>
        </Card>
      </>
    )
  }
  const done = week.sessions.filter((s) => s.done).length
  return (
    <>
      <SectionHeading
        icon="event_note"
        title="This week"
        caption={`Week ${week.week} · ${week.phase} · ${formatDate(week.start)} – ${formatDate(addDays(week.end, -1))}`}
      />
      <Card style={{ gap: 4 }}>
        <T style={{ fontWeight: '700' }}>
          {done} of {week.sessions.length} done · {Number((week.doneMeters / 1000).toFixed(1))} of ≈ {kmText(week.plannedMeters)}
        </T>
        {week.sessions.map((s, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: c.cardBorder }}>
            <Icon
              name={s.done ? 'check_circle' : SESSION_ICONS[s.type]}
              size={22}
              color={s.done ? c.positive : HARD_SESSIONS.has(s.type) ? c.primaryText : c.muted}
              label={s.done ? 'Done' : undefined}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <T style={{ fontWeight: '600', textDecorationLine: s.done ? 'line-through' : 'none' }}>
                {s.title}
                {/* The detail starts with the distance, except for hard sessions with a warm-up */}
                {HARD_SESSIONS.has(s.type) ? ` · ${kmText(s.meters)} in all` : ''}
              </T>
              <Caption>{s.detail}</Caption>
              {s.done && (
                <Pressable
                  onPress={() => router.push(`/activity/${s.done!.id}`)}
                  accessibilityRole="link"
                  accessibilityLabel={`Done with ${s.done.name} on ${formatDate(s.done.date)}`}
                >
                  <T style={{ fontSize: 12, color: c.primaryText }}>
                    Done: {s.done.name} on {formatDate(s.done.date)} ({kmText(s.done.meters)})
                  </T>
                </Pressable>
              )}
            </View>
          </View>
        ))}
        {week.extra.length > 0 && (
          <Caption>Also ran: {week.extra.map((a) => `${a.name} (${kmText(a.meters)})`).join(', ')}</Caption>
        )}
        <Caption>
          {week.notes.join(' ')} {paceSourceText(week.paceSource, main)} Suggestions follow your running; set an activity&apos;s kind (long run,
          tempo, interval) to tick off the right session.
        </Caption>
      </Card>
    </>
  )
}
