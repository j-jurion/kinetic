import { router } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { BADGE_TONE_COLORS, badgeView, compactBadges, type ActivityBadge, type BadgeView } from '@kinetic/shared/badges'
import { Icon } from './Icon'
import { useColors } from './ui'

function Chip({ view, compact }: { view: BadgeView; compact: boolean }) {
  const c = useColors()
  const tone = BADGE_TONE_COLORS[view.tone]
  const style = [
    styles.chip,
    compact && styles.compact,
    { backgroundColor: `${tone.base}26`, borderColor: `${tone.base}4d` },
  ]
  const content = (
    <>
      <Icon name={view.icon} size={compact ? 12 : 14} color={tone.base} />
      <Text style={{ color: c.dark ? tone.dark : tone.light, fontSize: compact ? 11 : 12, fontWeight: '600' }}>{view.label}</Text>
    </>
  )
  // In a list the whole card opens the activity, so its chips only explain themselves
  if (!compact && view.url) {
    const url = view.url
    return (
      <Pressable style={style} onPress={() => router.push(url as never)} accessibilityRole="link" accessibilityLabel={view.title}>
        {content}
      </Pressable>
    )
  }
  return (
    <View style={style} accessible accessibilityLabel={view.title}>
      {content}
    </View>
  )
}

/** What an activity stands out for (see the web app's ActivityBadges): compact in lists,
 * every badge in full under the title of the activity screen. */
export function ActivityBadges({ badges, compact = false, max = 3 }: { badges: ActivityBadge[] | undefined; compact?: boolean; max?: number }) {
  if (!badges?.length) return null
  if (!compact) {
    return (
      <View style={styles.row}>
        {badges.map((b, i) => (
          <Chip key={`${b.type}-${i}`} view={badgeView(b, i)} compact={false} />
        ))}
      </View>
    )
  }
  const views = compactBadges(badges)
  const hidden = views.length - max
  return (
    <View style={styles.row}>
      {views.slice(0, max).map((view) => (
        <Chip key={view.key} view={view} compact />
      ))}
      {hidden > 0 && (
        <Chip view={{ key: 'more', icon: 'more_horiz', tone: 'silver', label: `+${hidden}`, title: `${hidden} more badges` }} compact />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, borderWidth: 1, paddingLeft: 6, paddingRight: 9, paddingVertical: 2 },
  compact: { paddingLeft: 4, paddingRight: 7, paddingVertical: 1 },
})
