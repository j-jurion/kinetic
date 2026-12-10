import { activityTag } from '@kinetic/shared/format/format'

/** An activity's kind and intensity as one chip ("Tempo", "Social · Easy"); none for plain training. */
export function ActivityTag({ activity }: { activity: { kind: string; intensity?: string | null } }) {
  const tag = activityTag(activity)
  if (!tag) return null
  return (
    <span className="kind-chip" data-kind={tag.tone}>
      {tag.label}
    </span>
  )
}
