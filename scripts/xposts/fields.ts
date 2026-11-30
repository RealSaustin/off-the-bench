/** The search_posts_all fields every refresh call asks for */
export const FIELDS = { max_results: 25, sort_order: 'recency', 'post.fields': ['created_at', 'attachments'], expansions: ['author_id', 'attachments.media_keys'], 'user.fields': ['username', 'name', 'profile_image_url', 'verified'], 'media.fields': ['type', 'url', 'preview_image_url', 'variants', 'duration_ms', 'width', 'height'] }
/** Fan searches rank by relevancy and also ask for likes, the sensitive flag, language, links, follower counts and bios (used to filter, not stored) */
export const FAN_FIELDS = { ...FIELDS, sort_order: 'relevancy', 'post.fields': ['created_at', 'attachments', 'public_metrics', 'possibly_sensitive', 'lang', 'entities'], 'user.fields': [...FIELDS['user.fields'], 'public_metrics', 'description'] }
/** A fan search that keeps fewer than this many posts gets one more page (next_token) */
export const FAN_MORE_BELOW = 3
