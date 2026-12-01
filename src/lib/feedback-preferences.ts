import type { FeedbackSettings } from '../../supabase/functions/_shared/feedback'

/** Retain edited choices while refreshing untouched fields and the saved version. */
export function mergeFeedbackPreferences(draft: FeedbackSettings | null, previous: FeedbackSettings | null, canonical: FeedbackSettings): FeedbackSettings {
  if (previous && canonical.version < previous.version) return { ...(draft ?? previous) }
  const next = { ...canonical }
  if (draft && previous) {
    for (const key of ['proactive', 'daily', 'weekly', 'share_analytics'] as const) {
      if (draft[key] !== previous[key]) next[key] = draft[key]
    }
  }
  return next
}
