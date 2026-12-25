// Every request of the package, by its heading in docs/research/posting-google.md.
export const KEYS = [
  'accounts',
  'places',
  'place',
  'post.standard',
  'post.call',
  'post.offer',
  'post.event',
  'look.one',
  'look.list',
  'edit',
  'remove',
] as const;

export type RequestKey = (typeof KEYS)[number];
