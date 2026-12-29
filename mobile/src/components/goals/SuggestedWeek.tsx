// This week's suggested sessions, ticked off by the runs, rides or swims done: on the campaign screen,
// and on the dashboard for the campaign running now.
// The same as web/src/components/goals/SuggestedWeek.tsx.
import { useMemo } from 'react'
import { Pressable, View } from 'react-native'
import { router } from 'expo-router'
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
import { Icon, SportIcon } from '../Icon'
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
  brick: 'link',
}

/** A sport's own icon for its easy sessions; running has them in SESSION_ICONS. */
const EASY_ICONS: Record<string, string> = { swimming: 'pool', cycling: 'directions_bike' }

/** A session's icon: the easy ones show the sport, and in a week of several sports all of them do. */
const sessionIcon = (s: Pick<SuggestedSession, 'type' | 'sport'>, sport: string) =>
  s.sport ? (EASY_ICONS[s.sport] ?? SESSION_ICONS.easy) : ((s.type === 'easy' || s.type === 'shakeout') && EASY_ICONS[sport]) || SESSION_ICONS[s.type]

const excludedOf = (campaign: CampaignDetail) => new Set(campaign.activities.filter((a) => a.excluded).map((a) => a.id))

const weekCaption = (week: SuggestedWeek) => `Week ${week.week} · ${week.phase} · ${formatDate(week.start)} – ${formatDate(addDays(week.end, -1))}`

/**
 * A week's sessions; with `campaign` (on the dashboard) the card names the campaign, linking to
 * its screen, and the week, as there is no heading above it.
 */
export function SuggestedWeekCard({ week, main, campaign }: { week: SuggestedWeek; main: Goal | null; campaign?: Pick<Campaign, 'id' | 'name'> }) {
  const c = useColors()
  const done = week.sessions.filter((s) => s.done).length
  const profile = wordingProfile(main)
  const vol = profile.volumeText
  return (
    <Card style={{ gap: 4 }}>
      {campaign && (
        <Pressable onPress={() => router.push(`/campaigns/${campaign.id}`)} accessibilityRole="link" accessibilityLabel={`Open ${campaign.name}, ${weekCaption(week)}`}>
          <T style={{ fontSize: 12, fontWeight: '700', color: c.muted }}>
            <T style={{ fontSize: 12, fontWeight: '700', color: c.primaryText }}>{campaign.name}</T> · {weekCaption(week)}
          </T>
        </Pressable>
      )}
      <T style={{ fontWeight: '700' }}>
        {done} of {week.sessions.length} done · {progressText(week.doneVolume, week.plannedVolume, profile)}
      </T>
      {week.bySport && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 }}>
          {sportProgress(week, profile).map((s) => (
            <View key={s.sport} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <SportIcon sport={s.sport} size={16} />
              <Caption>{s.text}</Caption>
            </View>
          ))}
        </View>
      )}
      {week.sessions.map((s, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderColor: c.cardBorder }}>
          <Icon
            name={s.done ? 'check_circle' : sessionIcon(s, profile.key)}
            size={22}
            color={s.done ? c.positive : HARD_SESSIONS.has(s.type) ? c.primaryText : c.muted}
            label={s.done ? 'Done' : undefined}
          />
          <View style={{ flex: 1, gap: 2 }}>
            <T style={{ fontWeight: '600', textDecorationLine: s.done ? 'line-through' : 'none' }}>
              {s.title}
              {/* The detail starts with the distance or time, except for hard sessions with a warm-up */}
              {HARD_SESSIONS.has(s.type) ? ` · ${vol(s.volume)} in all` : ''}
            </T>
            <Caption>{s.detail}</Caption>
            {s.done && (
              <Pressable
                onPress={() => router.push(`/activity/${s.done!.id}`)}
                accessibilityRole="link"
                accessibilityLabel={`Done with ${s.done.name} on ${formatDate(s.done.date)}`}
              >
                <T style={{ fontSize: 12, color: c.primaryText }}>
                  Done: {s.done.name} on {formatDate(s.done.date)} ({vol(s.done.volume)})
                </T>
              </Pressable>
            )}
          </View>
        </View>
      ))}
      {week.extra.length > 0 && <Caption>Also {profile.pastTense}: {week.extra.map((a) => `${a.name} (${vol(a.volume)})`).join(', ')}</Caption>}
      <Caption>
        {week.notes.join(' ')} {weekPaceText(week, main)} {profile.matchingText}
      </Caption>
    </Card>
  )
}

/** The campaign screen's suggested sessions for this week, or nothing outside the campaign. */
export function SuggestedWeekSection({ campaign }: { campaign: CampaignDetail }) {
  const main = mainGoal(campaign.goals)
  // Paces that come from best efforts: the predicted finish, a swim's threshold pace, or both for a multisport race
  const wantsEfforts = needsEfforts(main)
  const { data: overview } = useApi<TrainingOverview>('/training')
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    wantsEfforts ? effortsPath(main!) : null,
  )
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const week = useMemo(() => {
    if (!overview || (wantsEfforts && !efforts && !effortsError)) return null
    return campaignSuggestedWeek(campaign, overview.activities, efforts, excludedOf(campaign), undefined, choice, tanda, overview.thresholds.max_hr)
  }, [overview, efforts, effortsError, wantsEfforts, campaign, choice, tanda])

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
  return (
    <>
      <SectionHeading icon="event_note" title="This week" caption={weekCaption(week)} />
      <SuggestedWeekCard week={week} main={main} />
    </>
  )
}

/**
 * The Dashboard's suggested sessions, for the campaign running now (the next goal's first).
 * Nothing without such a campaign.
 */
export function DashboardWeek({ campaigns, next }: { campaigns: Campaign[]; next: Goal | null }) {
  const chosen = useMemo(() => dashboardCampaign(campaigns, next), [campaigns, next])
  const { data: detail } = useApi<CampaignDetail>(chosen ? `/campaigns/${chosen.id}` : null)
  const main = detail ? mainGoal(detail.goals) : null
  const wantsEfforts = needsEfforts(main)
  const { data: overview } = useApi<TrainingOverview>(chosen ? '/training' : null)
  const { data: efforts, error: effortsError } = useApi<BestEffortRow[]>(
    wantsEfforts ? effortsPath(main!) : null,
  )
  const choice = usePredictionChoice()
  const tanda = useTandaEffect()
  const week = useMemo(() => {
    if (!chosen || detail?.id !== chosen.id || !overview || (wantsEfforts && !efforts && !effortsError)) return null
    return campaignSuggestedWeek(detail, overview.activities, efforts, excludedOf(detail), undefined, choice, tanda, overview.thresholds.max_hr)
  }, [chosen, detail, overview, efforts, effortsError, wantsEfforts, choice, tanda])

  if (!chosen || !week || week.kind !== 'week') return null
  return <SuggestedWeekCard week={week} main={main} campaign={chosen} />
}
