// The dashboard's activity calendar: the same month as web/src/components/ActivityCalendar.tsx,
// from the same shared monthCalendar(). Tapping a day lists what is on it, in place of the web's
// hover cards.
import { useMemo, useState } from 'react'
import { router } from 'expo-router'
import type { Href } from 'expo-router'
import { Pressable, View } from 'react-native'
import { km } from '@kinetic/shared/activities/activityList'
import { monthCalendar } from '@kinetic/shared/activities/dashboard'
import type { CalendarCampaignDay, CalendarDay } from '@kinetic/shared/activities/dashboard'
import { activitySport, formatDistance, formatDuration, parseDate, sportColor, sportLabel } from '@kinetic/shared/format/format'
import { GOAL_STATUS_LABELS, PRIORITY_COLORS, PRIORITY_LABELS } from '@kinetic/shared/goals/goals'
import type { ActivityRow, Campaign, Goal } from '@kinetic/shared/core/types'
import { useStoredFlag } from '../lib/storedFlag'
import type { Colors } from '../lib/theme'
import { Icon, SportIcon } from './Icon'
import { Card, T, useColors } from './ui'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
/** Icons a day shows before it sums up the rest as "+n": two fit a phone's narrow day. */
const MAX_ICONS = 2
/** Campaign colours, by their order in the month: the app's own colour first. */
const CAMPAIGN_COLORS = ['#f97316', '#8b5cf6', '#0ea5e9', '#14b8a6']
const MISSED_COLOR = '#9e9e9e'
const NO_GOALS: Goal[] = []
const NO_CAMPAIGNS: Campaign[] = []
/** Whether the calendar shows the training campaigns, kept on this device. */
const SHOW_CAMPAIGNS_KEY = 'kinetic.calendarShowCampaigns'
const GAP = 3
const LANE = 5

const shortDate = (value: string) =>
  parseDate(value)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? value
const sameDay = (a: Date, b: Date) => a.getTime() === b.getTime()

/** A goal's marker colour: its status once decided, else its priority. */
function goalColor(goal: Goal, c: Colors): string {
  if (goal.status === 'achieved') return c.positive
  if (goal.status === 'missed') return MISSED_COLOR
  return goal.priority === 'A' ? c.primary : PRIORITY_COLORS[goal.priority]
}

const activityDetails = (a: ActivityRow) =>
  [
    sportLabel(activitySport(a)),
    a.distance_meters ? formatDistance(a.distance_meters, a.sport) : null,
    a.duration_seconds ? formatDuration(a.duration_seconds) : null,
  ].filter(Boolean) as string[]

/** One day's piece of a campaign's bar along the bottom of the days it runs. */
function CampaignBar({ part, color, column }: { part: CalendarCampaignDay; color: string; column: number }) {
  // Joined across the gaps between days, rounded where the campaign starts and ends
  const left = part.starts ? 4 : column === 0 ? -1 : -1 - GAP / 2
  const right = part.ends ? 4 : column === 6 ? -1 : -1 - GAP / 2
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        bottom: 3 + part.lane * LANE,
        left,
        right,
        height: 3,
        backgroundColor: color,
        opacity: 0.85,
        borderTopLeftRadius: part.starts ? 2 : 0,
        borderBottomLeftRadius: part.starts ? 2 : 0,
        borderTopRightRadius: part.ends ? 2 : 0,
        borderBottomRightRadius: part.ends ? 2 : 0,
      }}
    />
  )
}

function Day({ day, column, lanes, colors, selected, onPress }: {
  day: CalendarDay
  column: number
  lanes: number
  colors: Map<number, string>
  selected: boolean
  onPress: () => void
}) {
  const c = useColors()
  const shown = day.activities.slice(0, MAX_ICONS)
  const more = day.activities.length - shown.length
  const active = day.inMonth && day.activities.length > 0
  const race = day.goals.some((g) => g.priority === 'A')
  const hasContent = day.activities.length > 0 || day.goals.length > 0
  const label = [
    day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
    day.activities.length ? `${day.activities.length} ${day.activities.length === 1 ? 'activity' : 'activities'}` : null,
    day.goals.length ? `${day.goals.length} ${day.goals.length === 1 ? 'goal' : 'goals'}` : null,
  ]
    .filter(Boolean)
    .join(', ')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled: !hasContent }}
      disabled={!hasContent}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 58,
        padding: 3,
        paddingBottom: 3 + lanes * LANE,
        gap: 3,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected || day.isToday ? c.primary : race ? 'rgba(249, 115, 22, 0.45)' : 'transparent',
        backgroundColor: !day.inMonth ? 'transparent' : race || active ? c.primarySoft : c.soft,
        opacity: day.inMonth ? 1 : 0.4,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
        <View
          style={{
            minWidth: 18,
            height: 18,
            paddingHorizontal: 3,
            borderRadius: 9,
            justifyContent: 'center',
            backgroundColor: day.isToday ? c.primary : 'transparent',
            marginRight: 'auto',
          }}
        >
          <T style={{ fontSize: 11, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'], color: day.isToday ? '#fff' : active ? c.text : c.muted }}>
            {day.date.getDate()}
          </T>
        </View>
        {day.goals.slice(0, 1).map((g) => (
          <View key={g.id} style={{ width: 15, height: 15, borderRadius: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: goalColor(g, c) }}>
            <Icon name={g.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={10} color="#fff" />
          </View>
        ))}
      </View>
      {day.activities.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
          {shown.map((a) => {
            const color = sportColor(activitySport(a))
            return (
              <View
                key={a.id}
                style={{ width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}29`, borderWidth: 1, borderColor: `${color}59` }}
              >
                <SportIcon sport={activitySport(a)} size={11} color={color} />
              </View>
            )
          })}
          {more > 0 && <T style={{ fontSize: 10, fontWeight: '700', color: c.muted, alignSelf: 'center' }}>+{more}</T>}
        </View>
      )}
      {day.campaigns.map((part) => (
        <CampaignBar key={part.campaign.id} part={part} column={column} color={colors.get(part.campaign.id) ?? CAMPAIGN_COLORS[0]} />
      ))}
    </Pressable>
  )
}

/** What is on the tapped day: its activities and goals, each opening its page. */
function DayDetails({ day }: { day: CalendarDay }) {
  const c = useColors()
  const row = { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 } as const
  return (
    <View style={{ gap: 2, borderTopWidth: 1, borderColor: c.cardBorder, paddingTop: 6 }}>
      <T style={{ fontWeight: '700' }}>{day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</T>
      {day.goals.map((g) => {
        const details = [PRIORITY_LABELS[g.priority], GOAL_STATUS_LABELS[g.status], g.campaign_name ? `Campaign: ${g.campaign_name}` : null].filter(Boolean)
        return (
          <Pressable
            key={`goal-${g.id}`}
            accessibilityRole="link"
            accessibilityLabel={`Goal: ${g.name}, ${details.join(', ')}`}
            onPress={() => router.push(`/goal/${g.id}` as Href)}
            style={({ pressed }) => [row, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={{ width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: goalColor(g, c) }}>
              <Icon name={g.kind === 'pr' ? 'emoji_events' : 'sports_score'} size={15} color="#fff" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1} style={{ fontWeight: '600' }}>{g.name}</T>
              <T muted numberOfLines={1} style={{ fontSize: 12 }}>{details.join(' · ')}</T>
            </View>
            <Icon name="chevron_right" size={20} color={c.muted} />
          </Pressable>
        )
      })}
      {day.activities.map((a) => {
        const details = activityDetails(a)
        return (
          <Pressable
            key={a.id}
            accessibilityRole="link"
            accessibilityLabel={`${a.name}, ${details.join(', ')}`}
            onPress={() => router.push(`/activity/${a.id}`)}
            style={({ pressed }) => [row, { opacity: pressed ? 0.6 : 1 }]}
          >
            <SportIcon sport={activitySport(a)} size={22} color={sportColor(activitySport(a))} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T numberOfLines={1} style={{ fontWeight: '600' }}>{a.name}</T>
              <T muted numberOfLines={1} style={{ fontSize: 12 }}>{details.join(' · ')}</T>
            </View>
            <Icon name="chevron_right" size={20} color={c.muted} />
          </Pressable>
        )
      })}
    </View>
  )
}

/** The first day of the month of the latest goal or campaign end still ahead, if any. */
function lastPlannedMonth(goals: Goal[], campaigns: Campaign[], today: Date): Date | null {
  let latest: Date | null = null
  for (const value of [...goals.map((g) => g.date), ...campaigns.map((cp) => cp.end_date)]) {
    const date = parseDate(value)
    if (date && date > today && (!latest || date > latest)) latest = date
  }
  return latest && new Date(latest.getFullYear(), latest.getMonth(), 1)
}

function HeaderButton({ icon, text, label, onPress, disabled, pressed: on }: {
  icon?: string
  text?: string
  label: string
  onPress: () => void
  disabled?: boolean
  /** For a switch: whether it is on. */
  pressed?: boolean
}) {
  const c = useColors()
  const color = on ? c.primaryText : text && !icon ? c.primaryText : on === false ? c.muted : c.text
  return (
    <Pressable
      accessibilityRole={on === undefined ? 'button' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={on === undefined ? { disabled } : { checked: on }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 32,
        minWidth: 32,
        paddingHorizontal: text ? 8 : 0,
        justifyContent: 'center',
        borderRadius: 8,
        borderWidth: 1,
        borderColor: on ? 'rgba(249, 115, 22, 0.45)' : c.border,
        backgroundColor: on ? c.primarySoft : pressed ? c.soft : c.card,
        opacity: disabled ? 0.35 : 1,
      })}
    >
      {icon && <Icon name={icon} size={18} color={color} />}
      {text && <T style={{ fontSize: 12, fontWeight: '600', color }}>{text}</T>}
    </Pressable>
  )
}

/**
 * A month of activities, one sport-coloured icon per activity on its day, with goals flagged on
 * their date and campaigns as bars along the days they run. Starts at the current month; steps
 * back to `earliest` and ahead to the last goal or campaign planned.
 */
export function ActivityCalendar({ activities, earliest, goals = NO_GOALS, campaigns = NO_CAMPAIGNS }: {
  activities: ActivityRow[]
  /** The first day the activities cover: the calendar steps back to its month. */
  earliest: Date
  goals?: Goal[]
  campaigns?: Campaign[]
}) {
  const c = useColors()
  const today = new Date()
  const current = new Date(today.getFullYear(), today.getMonth(), 1)
  const [month, setMonth] = useState(current)
  const [selected, setSelected] = useState<Date | null>(null)
  const [showCampaigns, setShowCampaigns] = useStoredFlag(SHOW_CAMPAIGNS_KEY, true)
  const shownCampaigns = showCampaigns ? campaigns : NO_CAMPAIGNS
  const cal = useMemo(
    () => monthCalendar(activities, month, { goals, campaigns: shownCampaigns }),
    [activities, month, goals, shownCampaigns],
  )
  const first = new Date(earliest.getFullYear(), earliest.getMonth(), 1)
  const last = lastPlannedMonth(goals, campaigns, today) ?? current
  const go = (to: Date) => {
    setMonth(to)
    setSelected(null)
  }
  const step = (by: number) => go(new Date(month.getFullYear(), month.getMonth() + by, 1))
  const title = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
  const colors = new Map(cal.campaigns.map(({ campaign }, i) => [campaign.id, CAMPAIGN_COLORS[i % CAMPAIGN_COLORS.length]]))
  const monthGoals = cal.weeks.flat().filter((d) => d.inMonth).flatMap((d) => d.goals)
  const selectedDay = selected && cal.weeks.flat().find((d) => sameDay(d.date, selected))
  const summary = [
    [cal.count, cal.count === 1 ? 'activity' : 'activities'],
    [cal.activeDays, `active ${cal.activeDays === 1 ? 'day' : 'days'}`],
    ...(cal.meters > 0 ? [[km(cal.meters), '']] : []),
    ...(monthGoals.length ? [[monthGoals.length, monthGoals.length === 1 ? 'goal' : 'goals']] : []),
  ] as [number | string, string][]

  return (
    <Card style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="calendar_month" size={20} color={c.primary} />
        <T style={{ flex: 1, fontSize: 16, fontWeight: '700' }} numberOfLines={1}>{title}</T>
        {campaigns.length > 0 && (
          <HeaderButton
            icon={showCampaigns ? 'visibility' : 'visibility_off'}
            label="Training campaigns"
            pressed={showCampaigns}
            onPress={() => setShowCampaigns(!showCampaigns)}
          />
        )}
        {!sameDay(month, current) && <HeaderButton text="Today" label="Back to this month" onPress={() => go(current)} />}
        <HeaderButton icon="chevron_left" label="Previous month" onPress={() => step(-1)} disabled={!(month > first)} />
        <HeaderButton icon="chevron_right" label="Next month" onPress={() => step(1)} disabled={!(month < last)} />
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 2 }}>
        {summary.map(([value, unit]) => (
          <T key={unit || 'km'} muted style={{ fontSize: 13 }}>
            <T style={{ fontSize: 13, fontWeight: '700' }}>{value}</T>
            {unit ? ` ${unit}` : ''}
          </T>
        ))}
      </View>

      <View style={{ gap: GAP }} accessibilityLabel={`Activities in ${title}`}>
        <View style={{ flexDirection: 'row', gap: GAP }}>
          {WEEKDAYS.map((d) => (
            <T key={d} muted style={{ flex: 1, textAlign: 'center', fontSize: 10, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              {d}
            </T>
          ))}
        </View>
        {cal.weeks.map((week) => (
          <View key={week[0].date.getTime()} style={{ flexDirection: 'row', gap: GAP }}>
            {week.map((day, column) => (
              <Day
                key={day.date.getTime()}
                day={day}
                column={column}
                lanes={cal.lanes}
                colors={colors}
                selected={!!selected && sameDay(day.date, selected)}
                onPress={() => setSelected(selected && sameDay(day.date, selected) ? null : day.date)}
              />
            ))}
          </View>
        ))}
      </View>

      {selectedDay && <DayDetails day={selectedDay} />}

      {cal.campaigns.length > 0 && (
        <View style={{ gap: 2 }}>
          {cal.campaigns.map(({ campaign }) => (
            <Pressable
              key={campaign.id}
              accessibilityRole="link"
              accessibilityLabel={`Campaign ${campaign.name}, ${shortDate(campaign.start_date)} to ${shortDate(campaign.end_date)}`}
              onPress={() => router.push(`/campaigns/${campaign.id}` as Href)}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, opacity: pressed ? 0.6 : 1 })}
            >
              <View style={{ width: 16, height: 4, borderRadius: 2, backgroundColor: colors.get(campaign.id) }} />
              <T numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, fontWeight: '600' }}>{campaign.name}</T>
              <T muted style={{ fontSize: 12 }}>
                {shortDate(campaign.start_date)} – {shortDate(campaign.end_date)}
              </T>
            </Pressable>
          ))}
        </View>
      )}

      {cal.sports.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 }}>
          {cal.sports.map((sport) => (
            <View key={sport} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: sportColor(sport) }} />
              <T muted style={{ fontSize: 12 }}>{sportLabel(sport)}</T>
            </View>
          ))}
        </View>
      )}
    </Card>
  )
}
