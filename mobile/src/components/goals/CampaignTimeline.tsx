// Campaigns as bars over time and goals as flags on them, with a line at today: the mobile
// version of the web timeline, from the same layout (timelineLayout in packages/shared/src/goals/goals.ts).
import { useMemo, useRef } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { router } from 'expo-router'
import { formatDate, sportColor } from '@kinetic/shared/format/format'
import { GOAL_STATUS_LABELS, mainGoal, timelineLayout } from '@kinetic/shared/goals/goals'
import type { TimelineBar, TimelineRange } from '@kinetic/shared/goals/goals'
import type { ScrollViewInstance } from 'react-native'
import type { Campaign, Goal } from '@kinetic/shared/core/types'
import type { Colors } from '../../lib/theme'
import { Icon } from '../Icon'
import { T, useColors } from '../ui'

const LANE_HEIGHT = 44
const AXIS_HEIGHT = 22
/** Wide enough for bar labels to read; it scrolls sideways. */
const WIDTH = 720

/** B and C goals: plain grey, so only the A goals carry their sport's colour (as --timeline-minor on web). */
const MINOR = '#9ca3af'

const pct = (n: number) => `${n}%` as const

/** A bar's colours: the sport of its A goal while it runs or is still to come, its outcome once finished. */
function barColors(bar: TimelineBar, c: Colors, color: string): { backgroundColor: string; borderColor: string; borderStyle: 'solid' | 'dashed' } {
  if (bar.state === 'upcoming') return { backgroundColor: 'transparent', borderColor: color, borderStyle: 'dashed' }
  if (bar.state === 'active') return { backgroundColor: `${color}38`, borderColor: color, borderStyle: 'solid' }
  if (bar.status === 'achieved') return { backgroundColor: 'rgba(34, 197, 94, 0.2)', borderColor: 'rgba(34, 197, 94, 0.45)', borderStyle: 'solid' }
  if (bar.status === 'missed') return { backgroundColor: 'rgba(245, 158, 11, 0.2)', borderColor: 'rgba(245, 158, 11, 0.45)', borderStyle: 'solid' }
  return { backgroundColor: c.soft, borderColor: c.border, borderStyle: 'solid' }
}

export function CampaignTimeline({ campaigns, goals, range }: { campaigns: Campaign[]; goals: Goal[]; range: TimelineRange }) {
  const c = useColors()
  const layout = useMemo(() => timelineLayout(campaigns, goals, new Date(), range), [campaigns, goals, range])
  const scroller = useRef<ScrollViewInstance>(null)
  if (!layout) return null
  const height = Math.max(1, layout.lanes) * LANE_HEIGHT
  const today = layout.today

  return (
    <ScrollView
      ref={scroller}
      horizontal
      showsHorizontalScrollIndicator={false}
      // Start with today in the middle
      onLayout={(e) => {
        if (today === null) return
        const visible = e.nativeEvent.layout.width
        scroller.current?.scrollTo({ x: Math.max(0, (today / 100) * WIDTH - visible / 2), animated: false })
      }}
    >
      <View style={{ width: WIDTH }}>
        <View style={{ height: AXIS_HEIGHT }}>
          {layout.ticks.map((t) => (
            <T
              key={t.left}
              style={{ position: 'absolute', left: pct(t.left), transform: [{ translateX: -14 }], fontSize: 11, color: t.year ? c.text : c.muted, fontWeight: t.year ? '800' : '400' }}
            >
              {t.label}
            </T>
          ))}
          {today !== null && (
            <View style={{ position: 'absolute', left: pct(today), bottom: 2, transform: [{ translateX: -20 }], backgroundColor: c.negative, borderRadius: 4, paddingHorizontal: 4 }}>
              <T style={{ color: '#fff', fontSize: 9, fontWeight: '800', letterSpacing: 0.6 }}>TODAY</T>
            </View>
          )}
        </View>
        <View style={{ height, borderRadius: 10, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.soft, overflow: 'hidden' }}>
          {layout.ticks.map((t) => (
            <View key={t.left} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(t.left), width: t.year ? 2 : 1, backgroundColor: c.border }} />
          ))}
          {layout.bars.map((bar) => {
            const cp = bar.campaign
            const color = sportColor(mainGoal(cp.goals)?.sport, c.primary)
            const colors = barColors(bar, c, color)
            return (
              <Pressable
                key={cp.id}
                onPress={() => router.push(`/campaigns/${cp.id}`)}
                accessibilityRole="link"
                accessibilityLabel={`${cp.name}, ${formatDate(cp.start_date)} to ${formatDate(cp.end_date)}`}
                style={{
                  position: 'absolute', left: pct(bar.left), width: pct(bar.width), top: bar.lane * LANE_HEIGHT + 8, height: 28, minWidth: 6,
                  borderRadius: 8, borderWidth: 1, overflow: 'hidden', justifyContent: 'center', ...colors,
                }}
              >
                {bar.state === 'active' && (
                  <View style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: pct(bar.fraction * 100), backgroundColor: `${color}55` }} />
                )}
                <T numberOfLines={1} style={{ paddingHorizontal: 8, fontSize: 12, fontWeight: '700' }}>{cp.name}</T>
              </Pressable>
            )
          })}
          {layout.markers.map((m) => {
            const g = m.goal
            const main = g.priority === 'A'
            // A in its sport's colour, B and C plain grey, each smaller; the outcome fills the marker
            const size = main ? 26 : g.priority === 'B' ? 21 : 17
            const color = main ? sportColor(g.sport, c.primary) : MINOR
            const fill = g.status === 'achieved' ? 'rgba(34, 197, 94, 0.3)' : g.status === 'missed' ? 'rgba(239, 68, 68, 0.25)' : c.card
            return (
              <Pressable
                key={g.id}
                onPress={() => router.push(`/goal/${g.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`${g.name}, ${g.priority} goal, ${GOAL_STATUS_LABELS[g.status]}`}
                hitSlop={8}
                style={{
                  position: 'absolute', left: pct(m.left), top: m.lane * LANE_HEIGHT + LANE_HEIGHT / 2 - size / 2,
                  transform: [{ translateX: -size / 2 }], width: size, height: size, borderRadius: size / 2,
                  borderWidth: g.priority === 'C' ? 1.5 : 2, borderColor: color, backgroundColor: fill, alignItems: 'center', justifyContent: 'center',
                }}
              >
                <Icon name={g.kind === 'pr' ? 'emoji_events' : 'flag'} size={main ? 15 : g.priority === 'B' ? 12 : 10} color={color} />
              </Pressable>
            )
          })}
          {today !== null && (
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: pct(today), width: 2, marginLeft: -1, backgroundColor: c.negative }} />
          )}
        </View>
      </View>
    </ScrollView>
  )
}
