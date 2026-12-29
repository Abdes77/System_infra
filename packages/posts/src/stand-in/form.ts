// The form a pretended network speaks: plain JSON on two hosts of its own, the account in the address
// (`?account=`). What `wire.ts` writes and `read.ts` takes stands here once; how a network behaves is in
// `network.ts`, what it refuses in `judge.ts`.
import type { ChannelRules, MediaKind, Network, PartRules, PostForm } from '../rules.ts';

export const hostOf = (network: Network): string => `${network}.pretended.invalid`;
export const uploadHostOf = (network: Network): string => `upload.${network}.pretended.invalid`;

/** The numbers of a file, told with it: a pretended network opens none. */
export interface FileNumbers {
  /** Our `mediaId`. */
  name: string;
  kind: MediaKind;
  format: string;
  codec: string | null;
  width: number;
  height: number;
  bytes: number;
  seconds: number | null;
  alt: string;
  /** The network's own mark for AI; null: it has no field for it. */
  ai: boolean | null;
  /** Where the network fetches it; null: it is uploaded. */
  url: string | null;
}
export interface PostBody {
  text: string;
  title: string | null;
  link: { url: string; title: string | null } | null;
  options: Readonly<Record<string, string>>;
  /** Files told with the post itself. */
  files: readonly FileNumbers[];
  /** Files the network has already, by its ids. */
  ids: readonly string[];
}

/** None, one picture, several, or one video; null: no form (definition 10). */
export function formOfKinds(kinds: readonly MediaKind[]): PostForm | null {
  if (kinds.length === 0) return 'text';
  if (kinds.every((kind) => kind === 'picture')) return kinds.length === 1 ? 'picture' : 'pictures';
  return kinds.length === 1 ? 'video' : null;
}

/** TikTok has no call that publishes: the last part of the file does. */
export const lastPartPublishes = (network: Network): boolean => network === 'tiktok';

/** Whether something nobody sees is made first, and a look asks about it. */
export const needsDraft = (rules: ChannelRules, form: PostForm): boolean =>
  rules.once[form] === 'two_step' || lastPartPublishes(rules.network);

/** A post that is taken first and public later, when the network takes its time (`worksForMs`). */
export const isAccepted = (network: Network, form: PostForm): boolean =>
  network === 'google_business' ||
  network === 'tiktok' ||
  (form === 'video' && (network === 'facebook' || network === 'linkedin'));

/**
 * How the files come: `in_post` by address with the post or draft; `apart` each made before it (all that we
 * upload, and the children of a row); `with_draft` uploaded to the address the draft hands out.
 */
export function filesWay(
  rules: ChannelRules,
  kinds: readonly MediaKind[],
): 'in_post' | 'apart' | 'with_draft' {
  const [kind] = kinds;
  if (kind === undefined) return 'in_post';
  if (kinds.length > 1) return 'apart';
  const by = (kind === 'picture' ? rules.pictures : rules.video)?.by;
  const form = kind === 'picture' ? 'picture' : 'video';
  if (by === 'address') return 'in_post';
  return needsDraft(rules, form) ? 'with_draft' : 'apart';
}

/**
 * The size of every part but the last for a file of `total` bytes, or null when it cannot be divided so.
 * `own`: as large as allowed, what is left is a part of its own. `in_last`: equal parts, as many as
 * possible, and what is left goes into the last one.
 */
export function partSize(total: number, parts: PartRules | null): number | null {
  if (parts === null || total <= parts.most) return total;
  const whole = (bytes: number) => Math.floor(bytes / parts.step) * parts.step;
  if (parts.rest === 'own') return whole(parts.most) > 0 ? whole(parts.most) : null;
  const fewest = Math.ceil(total / parts.most);
  const most = Math.min(Math.floor(total / parts.least), fewest + 1_000);
  for (let n = most; n >= fewest; n -= 1) {
    const size = whole(total / n);
    if (size >= parts.least && size > 0 && total - (n - 1) * size <= parts.most) return size;
  }
  return null;
}

/** The app's secret a pretended network signs its notices with, unless told another. */
export const PRETENDED_SECRET = 'pretended-secret';
export const SIGNATURE_HEADER = 'x-pretended-signature';
/** A plain sum over secret, body and secret. Ours alone and no protection: no pattern for a real one. */
export function signatureOf(body: Uint8Array, secret: string): string {
  const key = new TextEncoder().encode(secret);
  let sum = 0;
  for (const part of [key, body, key]) {
    for (const byte of part) sum = (Math.imul(sum, 31) + byte + 1) | 0;
  }
  return (sum >>> 0).toString(16).padStart(8, '0');
}
