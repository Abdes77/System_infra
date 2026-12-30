// The files that stand at the addresses Meta fetches. The small Graph opens none: it takes the numbers from
// here, as Meta would from the bytes.
import type { SendMedia } from '../../../posts/src/wire.ts';

type Numbers = Omit<SendMedia, 'alt' | 'ai' | 'url'>;
const picture = (mediaId: string, more: Partial<Numbers> = {}): Numbers => ({
  mediaId,
  kind: 'picture',
  format: 'jpeg',
  width: 1080,
  height: 1080,
  bytes: 400_000,
  seconds: null,
  codec: null,
  ...more,
});
const video = (mediaId: string, more: Partial<Numbers> = {}): Numbers => ({
  mediaId,
  kind: 'video',
  format: 'mp4',
  width: 1080,
  height: 1920,
  bytes: 9_000_000,
  seconds: 30,
  codec: 'h264',
  ...more,
});

const ALL = [
  picture('boat'),
  picture('mast'),
  picture('harbour'),
  picture('huge', { bytes: 12_000_000 }),
  picture('narrow', { width: 400, height: 1600 }),
  video('tour'),
  video('endless', { seconds: 1_200 }),
];
export type FileName = 'boat' | 'mast' | 'harbour' | 'huge' | 'narrow' | 'tour' | 'endless';

export const addressOf = (name: string): string => `https://files.example/${name}?signature=s`;
const BY_ADDRESS: ReadonlyMap<string, Numbers> = new Map(
  ALL.map((one) => [addressOf(one.mediaId), one]),
);
/** null: nothing can be fetched there. */
export const fileAt = (url: string): Numbers | null => BY_ADDRESS.get(url) ?? null;

export function mediaOf(name: FileName, alt: string, ai = false): SendMedia {
  const url = addressOf(name);
  const numbers = fileAt(url);
  if (numbers === null) throw new TypeError(`no file ${name}`);
  return { ...numbers, alt, ai, url };
}
