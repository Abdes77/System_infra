// The ids LinkedIn gives: a share or a ugcPost for a post, its thread, a number for each comment in it. The
// pretended network counts `post-3` and `comment-7`; outside of the front nobody sees those.
export interface Ids {
  /** The URN of a post of the network. */
  postUrn(post: string): string;
  /** The thread its comments stand in. */
  threadOf(post: string): string;
  commentUrn(comment: string, post: string): string;
  /** The post a share, ugcPost or thread stands for; null for any other form or number. */
  postOf(urn: string): string | null;
  /** The comment behind its own URN, in the thread it stands in. */
  commentOf(urn: string): string | null;
}

const POST = '7000000000';
const THREAD = '7100000000';
const COMMENT = '7200000000';
const pad = (n: string) => n.padStart(9, '0');
const countOf = (name: string): string => /^[a-z]+-([1-9][0-9]{0,8})$/.exec(name)?.[1] ?? '';
/** The count at the end of a number of ours, or null. */
function countIn(number: string, begins: string): number | null {
  const isOurs = /^[0-9]{19}$/.test(number) && number.startsWith(begins);
  return isOurs ? Number(number.slice(begins.length)) : null;
}

/** The bare id of a comment, and the comment behind it. */
export const numberOf = (comment: string): string => `${COMMENT}${pad(countOf(comment))}`;
export const commentWith = (number: string): string | null => {
  const n = countIn(number, COMMENT);
  return n === null ? null : `comment-${n}`;
};

/** `isUgc`: whether LinkedIn keeps this post as a ugcPost; the recorded answers show one for a video. */
export function idsOf(isUgc: (post: string) => boolean): Ids {
  const postUrn = (post: string): string =>
    `urn:li:${isUgc(post) ? 'ugcPost' : 'share'}:${POST}${pad(countOf(post))}`;
  // An `activity` for a share, as the samples of the comments page have it; the ugcPost itself for one,
  // as those of the social actions page.
  const threadOf = (post: string): string =>
    isUgc(post) ? postUrn(post) : `urn:li:activity:${THREAD}${pad(countOf(post))}`;
  const postOf = (urn: string): string | null => {
    const [, kind, number = ''] = /^urn:li:(share|ugcPost|activity):([0-9]+)$/.exec(urn) ?? [];
    const n = countIn(number, kind === 'activity' ? THREAD : POST);
    const post = `post-${n}`;
    return n !== null && [postUrn(post), threadOf(post)].includes(urn) ? post : null;
  };
  return {
    postUrn,
    threadOf,
    postOf,
    commentUrn: (comment, post) => `urn:li:comment:(${threadOf(post)},${numberOf(comment)})`,
    commentOf(urn) {
      const [, thread = '', number = ''] = /^urn:li:comment:\((.+),([0-9]+)\)$/.exec(urn) ?? [];
      return postOf(thread) === null ? null : commentWith(number);
    },
  };
}
