// Every request and notice of the package, by its heading in docs/research/posting-linkedin.md.
export const KEYS = [
  'accounts.list',
  'accounts.names',
  'accounts.facts',
  'image.start',
  'image.upload',
  'image.status',
  'post.text',
  'post.article',
  'post.picture',
  'post.pictures',
  'video.start',
  'video.part',
  'video.finish',
  'video.status',
  'post.video',
  'look.one',
  'look.list',
  'edit',
  'remove',
  'comments.notice',
  'notices.list',
  'figures.shares',
  'figures.ugc',
  'figures.both',
  'comments.list',
  'comments.under',
  'comments.one',
  'comments.answer',
  'names.people',
  'names.organizations',
] as const;

export type RequestKey = (typeof KEYS)[number];

/** Their page promises a status and shows no body: nothing in the answer can be taken away. */
export const STATUS_ONLY = [
  'image.upload',
  'video.finish',
  'edit',
  'remove',
] as const satisfies readonly RequestKey[];
