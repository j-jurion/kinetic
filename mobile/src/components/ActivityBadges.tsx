import { Text, View } from 'react-native'
import { badgeIcons, type ActivityBadge } from '@kinetic/shared/badges'
import { Icon } from './Icon'

/** A medal with the place on it, for podium places: a ribbon above a disc with the number. */
function PlaceMedal({ place, color, size, label }: { place: number; color: string; size: number; label: string }) {
  const disc = size * 0.68
  return (
    <View style={{ width: size, height: size, alignItems: 'center' }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <View style={{ width: size * 0.42, height: size * 0.36, backgroundColor: color, opacity: 0.6, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 }} />
      <View style={{ width: disc, height: disc, borderRadius: disc / 2, backgroundColor: color, marginTop: -size * 0.06, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: '#fff', fontSize: disc * 0.62, fontWeight: '800', lineHeight: disc }}>{place}</Text>
      </View>
    </View>
  )
}

/** Small icons next to an activity's name for what it stands out for (see the web app's
 * ActivityBadges); screen readers read what each stands for. */
export function ActivityBadges({ badges, size = 15 }: { badges: ActivityBadge[] | undefined; size?: number }) {
  const icons = badgeIcons(badges)
  if (!icons.length) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {icons.map((b) =>
        b.place ? (
          <PlaceMedal key={b.key} place={b.place} color={b.color} size={size} label={b.title} />
        ) : (
          <Icon key={b.key} name={b.icon} size={size} color={b.color} label={b.title} />
        ),
      )}
    </View>
  )
}
