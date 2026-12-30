// What Meta's things hold and what its lists name, from docs/research/posting-meta.md: a field, a metric or a
// permission that no page names is not here, and asking for it is an error.
import type { Fields } from './form.ts';

const PERSON: Fields = { id: true, name: true, username: true };
export const PAGE_FIELDS: Fields = {
  id: true,
  name: true,
  username: true,
  tasks: true,
  access_token: true,
  category: true,
  instagram_business_account: PERSON,
};
export const FEED_FIELDS: Fields = {
  id: true,
  message: true,
  created_time: true,
  is_published: true,
  from: PERSON,
  application: PERSON,
  attachments: { url: true, unshimmed_url: true, title: true, type: true },
};
/** `is_hidden` can be set, and no page lists it among what can be read. */
export const FB_COMMENT: Fields = {
  id: true,
  message: true,
  created_time: true,
  from: PERSON,
  parent: { id: true },
  can_comment: true,
  comment_count: true,
};
export const IG_COMMENT: Fields = {
  id: true,
  text: true,
  timestamp: true,
  username: true,
  from: PERSON,
  user: { id: true },
  hidden: true,
  parent_id: true,
  media: { id: true, media_product_type: true },
};
export const MEDIA_FIELDS: Fields = { id: true, caption: true, permalink: true, timestamp: true };
export const LIMIT_FIELDS: Fields = { quota_usage: true, config: true };
export const VIDEO_FIELDS: Fields = { id: true, status: true };
export const CONTAINER_FIELDS: Fields = { id: true, status_code: true, status: true };
export const FIGURES = {
  post: {
    post_media_view: 'shown',
    post_total_media_view_unique: 'reached',
    post_clicks: 'clicks',
  },
  // `post_impressions_unique` has ended for all versions.
  reel: { fb_reels_total_plays: 'shown' },
  media: { views: 'shown', viewers: 'reached', total_interactions: 'interactions' },
} as const;
export const GRANTS = {
  facebook: {
    publish: ['pages_show_list', 'pages_manage_posts'],
    comments: ['pages_manage_engagement', 'pages_read_user_content'],
    figures: ['read_insights'],
  },
  instagram: {
    publish: ['instagram_basic', 'instagram_content_publish'],
    comments: ['instagram_manage_comments'],
    figures: ['instagram_manage_insights'],
  },
} as const;
export const VERBS = {
  added: 'add',
  edited: 'edited',
  removed: 'remove',
  hidden: 'hide',
  shown: 'unhide',
} as const;
