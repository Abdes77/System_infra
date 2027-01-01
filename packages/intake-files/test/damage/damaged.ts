// The damaged copies of the committed fixed files: which file, and what is done to it, follows from
// the seed and the number of the copy alone, so that each can be made again by itself.
import { readdirSync, readFileSync } from 'node:fs';
import { openArchive } from '../../src/archive.ts';
import { isArchive } from '../../src/detect.ts';
import { Budget, effectiveLimits } from '../../src/limits.ts';
import { archive, type Entry } from '../make/archive.ts';
import { joined, utf8 } from '../make/bytes.ts';
import { random } from '../random.ts';

/** Each format with the extension its files are read by, a hint among the text formats. */
const FORMATS = [
  ['csv', 'csv'],
  ['xlsx', 'xlsx'],
  ['vcard', 'vcf'],
  ['json', 'json'],
  ['zip', 'zip'],
] as const;

const folderOf = (format: string) => new URL(`../fixtures/${format}/`, import.meta.url);
const FILES = new Map(FORMATS.map(([format]) => [format, readdirSync(folderOf(format)).sort()]));

type Random = ReturnType<typeof random>;

/** One to three times: bytes flipped, a piece cut out, the end cut off, or a piece repeated. */
export function damaged(bytes: Uint8Array, { upTo, pick }: Random): Uint8Array {
  let out: Uint8Array = new Uint8Array(bytes);
  for (let times = 1 + upTo(2); times > 0 && out.length; times--) {
    const at = upTo(out.length - 1);
    const end = at + 1 + upTo(out.length - at - 1);
    const how = pick(['flip', 'end', 'middle', 'repeat'] as const);
    if (how === 'flip') {
      for (let i = upTo(31); i >= 0; i--) {
        const flipped = upTo(out.length - 1);
        out[flipped] = (out[flipped] ?? 0) ^ (1 + upTo(254));
      }
    } else if (how === 'end') out = out.slice(0, at);
    else if (how === 'middle') out = joined(out.subarray(0, at), out.subarray(end));
    else out = joined(out.subarray(0, end), out.subarray(at));
  }
  return out;
}

/**
 * An archive with one entry damaged and packed again, so that its size and CRC-32 are right and the
 * readers behind the unpacking see the damage. An archive inside may be opened in the same way.
 */
async function damagedInside(bytes: Uint8Array, by: Random): Promise<Uint8Array> {
  const { entries, unpack } = await openArchive(bytes, new Budget(effectiveLimits()));
  const contents = await Promise.all(
    // Some fixed files hold an entry that cannot be read; it is an empty one here.
    entries.map((entry) => unpack(entry).catch(() => new Uint8Array())),
  );
  const filled = contents.flatMap((content, i) => (content.length ? [i] : []));
  const chosen = by.pick(filled);
  const packed: Entry[] = [];
  for (const [i, { name }] of entries.entries()) {
    let data = contents[i] ?? new Uint8Array();
    if (i === chosen)
      data = isArchive(data) && by.upTo(1) ? await damagedInside(data, by) : damaged(data, by);
    // Bit 11 says that the name is UTF-8.
    packed.push({ name: utf8(name), flags: 0x800, data, method: 8 });
  }
  return archive(packed);
}

export interface DamagedCopy {
  /** The fixed file, and `inside` when its unpacked content was damaged. */
  name: string;
  fileName: string;
  bytes: Uint8Array;
}

/** The `n`-th copy: the formats take turns, and of an archive every second copy is damaged inside. */
export async function damagedCopy(seed: number, n: number): Promise<DamagedCopy> {
  const [format, extension] = FORMATS[n % FORMATS.length] as (typeof FORMATS)[number];
  const turn = Math.floor(n / FORMATS.length);
  const files = FILES.get(format) ?? [];
  const file = files[Math.floor(turn / 2) % files.length] ?? '';
  const original = new Uint8Array(readFileSync(new URL(file, folderOf(format))));
  // Numbers next to each other would begin alike.
  const by = random(Math.imul(seed + n, 0x9e37_79b1) >>> 0);
  const isInside = turn % 2 === 1 && isArchive(original);
  return {
    name: `${format}/${file}${isInside ? ' inside' : ''}`,
    fileName: `file.${extension}`,
    bytes: isInside ? await damagedInside(original, by) : damaged(original, by),
  };
}
