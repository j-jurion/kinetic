import { View } from 'react-native'
import { badgeIcons, type ActivityBadge } from '@kinetic/shared/badges'
import { Icon } from './Icon'

/** Small icons next to an activity's name for what it stands out for (see the web app's
 * ActivityBadges); screen readers read what each stands for. */
export function ActivityBadges({ badges, size = 15 }: { badges: ActivityBadge[] | undefined; size?: number }) {
  const icons = badgeIcons(badges)
  if (!icons.length) return null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
      {icons.map((b) => (
        <Icon key={b.key} name={b.icon} size={size} color={b.color} label={b.title} />
      ))}
    </View>
  )
}
