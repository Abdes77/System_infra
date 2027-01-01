// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Archive, EntryFault, openArchive } from '../src/archive.ts';
import type { ReadLimits } from '../src/index.ts';
import { Budget, effectiveLimits, ReadStop } from '../src/limits.ts';
import { archive, type Entry, repeatedly, zipped } from './make/archive.ts';
import { joined, utf8 } from './make/bytes.ts';
import { fixed, hostile } from './make/zip.ts';

const MB = 1_000_000;
const budgetOf = (limits: Partial<ReadLimits> = {}) => new Budget(effectiveLimits(limits));

/** `whole:` for what refuses the file, `entry:` for a fault that a zip around it survives. */
function endOf(error: unknown): string {
  if (error instanceof ReadStop) return `whole: ${error.code} (${error.detail})`;
  if (error instanceof EntryFault) return `entry: ${error.code}`;
  throw error;
}
const contentOf = ({ unpack }: Archive, entry: Archive['entries'][number], upTo?: number) =>
  unpack(entry, upTo).then((bytes) => Buffer.from(bytes).toString(), endOf);

/** How the archive is refused, or each name with its text or its fault. */
async function read(
  bytes: Uint8Array,
  limits: Partial<ReadLimits> = {},
): Promise<string | [name: string, content: string][]> {
  const opened = await openArchive(bytes, budgetOf(limits)).catch(endOf);
  if (typeof opened === 'string') return opened;
  const out: [string, string][] = [];
  for (const entry of opened.entries) out.push([entry.name, await contentOf(opened, entry)]);
  return out;
}

const GOOD: [string, string] = ['good.csv', 'a,b\r\n1,2\r\n'];
const good: Entry = { name: GOOD[0], data: utf8(GOOD[1]) };
const OVERLAP = 'whole: corrupt (overlap)';
const TOO_LARGE = 'whole: unpacked_too_large (maxUnpackedBytes)';
const TOO_MANY = 'whole: too_many_entries (maxEntries)';

describe('an honest archive', () => {
  it.each(Object.entries(fixed))('%s gives every byte of every entry', async (_id, make) => {
    const bytes = make();
    // A second reader, `fflate`, says what is in it.
    const want = Object.entries(unzipSync(bytes));
    const { entries, unpack } = await openArchive(bytes, budgetOf());
    expect(entries.map((e) => e.declared)).toEqual(want.map(([, content]) => content.length));
    for (const [i, entry] of entries.entries()) {
      expect(entry.encrypted).toBe(false);
      expect(Buffer.from(want[i]?.[1] ?? []).equals(await unpack(entry))).toBe(true);
    }
  });

  it('gives names as the archive decodes them', async () => {
    const names = async (bytes: Uint8Array) =>
      (await openArchive(bytes, budgetOf())).entries.map((e) => e.name);
    expect(await names(fixed['utf8-names']())).toEqual(['Büro/Käufer.csv', '顧客.csv']);
    expect(await names(fixed['cp437-names']())).toEqual(['Köln.csv']);
    expect(await names(fixed['export-folders']())).toEqual([
      'export/',
      'export/2024/',
      'export/2024/clients.csv',
      'export/orders.csv',
      'export/none/',
    ]);
  });

  it('takes names as labels, whatever they say', async () => {
    const list = await read(hostile['names-outside']());
    expect(list).toEqual(
      ['../x.csv', '/etc/x.csv', 'C:/x.csv', '__proto__', 'constructor.csv', 'dir/y.csv'].map(
        (name, i) => [name, `n\r\n${i + 1}\r\n`],
      ),
    );
    expect(await read(hostile['name-twice']())).toEqual(
      ['1', '2', '3'].map((n) => ['x.csv', `n\r\n${n}\r\n`]),
    );
  });

  it('may have no entry, or only folders', async () => {
    expect(await read(archive([]))).toEqual([]);
    expect(await read(hostile['only-folders']())).toEqual([
      ['a/', ''],
      ['a/b/', ''],
    ]);
  });

  it('is read where it lies inside a larger buffer', async () => {
    const bytes = archive([good]);
    const around = joined(utf8('before'), bytes, utf8('after'));
    expect(await read(around.subarray(6, 6 + bytes.length))).toEqual([GOOD]);
  });
});

describe('an archive that lies', () => {
  const low = { maxUnpackedBytes: 2 * MB };

  it.each<[keyof typeof hostile, Partial<ReadLimits>, string | [string, string][]]>([
    // Honest sizes, and sizes and sums that are only declared.
    ['bomb-one', low, TOO_LARGE],
    ['bomb-many', low, TOO_LARGE],
    ['declared-over', low, TOO_LARGE],
    ['declared-sum-over', low, TOO_LARGE],
    ['declares-10', low, [['bomb.csv', 'entry: corrupt']]],
    ['declares-10-beside', low, [GOOD, ['bomb.csv', 'entry: corrupt'], ['last.csv', GOOD[1]]]],
    ['ends-early-beside', {}, [['short.csv', 'entry: corrupt'], GOOD]],
    ['crc-wrong', {}, [['changed.csv', 'entry: corrupt']]],
    ['crc-wrong-beside', {}, [GOOD, ['changed.csv', 'entry: corrupt']]],
    ['method-unknown-beside', {}, [['packed.csv', 'entry: corrupt'], GOOD]],
    ['overlap-same', {}, OVERLAP],
    ['overlap-inside', {}, OVERLAP],
    ['entries-5000', {}, TOO_MANY],
    ['encrypted-entry', {}, [['secret.csv', 'entry: encrypted']]],
    ['encrypted-entry-beside', {}, [GOOD, ['secret.csv', 'entry: encrypted']]],
    ['cut-off', {}, 'entry: corrupt'],
  ])('%s', async (id, limits, want) => {
    expect(await read(hostile[id](), limits)).toEqual(want);
  });

  it('says which entries are encrypted before they are unpacked', async () => {
    const { entries } = await openArchive(hostile['encrypted-entry-beside'](), budgetOf());
    expect(entries.map((e) => e.encrypted)).toEqual([false, true]);
  });

  it('refuses packed bytes that are no deflate stream, or only the start of one', async () => {
    const data = utf8('n\r\n'.repeat(1_000));
    const whole = new Uint8Array(deflateRawSync(data));
    const about = { size: data.length, crc: crc32(data) };
    const noise = Uint8Array.of(0xff, 0xff, 0xff, 0xff);
    const list = await read(
      archive([
        { name: 'noise', packed: { ...about, bytes: noise } },
        { name: 'cut', packed: { ...about, bytes: whole.subarray(0, whole.length - 3) } },
        { name: 'none', packed: { ...about, bytes: new Uint8Array() } },
        good,
      ]),
    );
    const bad = ['noise', 'cut', 'none'].map((name) => [name, 'entry: corrupt']);
    expect(list).toEqual([...bad, GOOD]);
  });

  it('refuses a stored entry of another length than it declares', async () => {
    const entry = (name: string, declared: number) => ({ ...good, name, declared });
    expect(await read(archive([entry('less', 9), entry('more', 11), entry('same', 10)]))).toEqual([
      ['less', 'entry: corrupt'],
      ['more', 'entry: corrupt'],
      ['same', GOOD[1]],
    ]);
  });

  it('faults an entry whose offset is no entry, and one whose bytes leave the file', async () => {
    const nowhere = archive([good, { name: 'far', at: () => 0xfffffff0 }]);
    expect(await read(nowhere)).toEqual([GOOD, ['far', 'entry: corrupt']]);
    // The packed size in the directory, 20 bytes into the header of the only entry.
    const long = archive([good]);
    new DataView(long.buffer).setUint32(directoryAt(long) + 20, 1_000_000, true);
    expect(await read(long)).toEqual([[GOOD[0], 'entry: corrupt']]);
  });
});

/** Where the end record says the directory begins. */
const directoryAt = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(bytes.length - 6, true);
/** A copy whose end record gives another number of entries, or another place of the directory. */
function ended(bytes: Uint8Array, to: { count?: number; at?: number }): Uint8Array {
  const out = bytes.slice();
  const view = new DataView(out.buffer);
  const end = out.length - 22;
  if (to.count !== undefined) {
    view.setUint16(end + 8, to.count, true);
    view.setUint16(end + 10, to.count, true);
  }
  if (to.at !== undefined) view.setUint32(end + 16, to.at, true);
  return out;
}
const end = (bytes: Uint8Array) => bytes.subarray(bytes.length - 22);

describe('the directory of an archive', () => {
  const three = archive(['1', '2', '3'].map((n) => ({ name: `${n}.csv`, data: utf8(n) })));
  const THREE = ['1', '2', '3'].map((n) => [`${n}.csv`, n]);

  it('allows exactly maxEntries, folders included', async () => {
    expect(await read(three, { maxEntries: 3 })).toEqual(THREE);
    expect(await read(three, { maxEntries: 2 })).toBe(TOO_MANY);
    expect(await read(hostile['only-folders'](), { maxEntries: 1 })).toBe(TOO_MANY);
  });

  it.each([0, 1, 2, 4, 65_535])('is refused when it declares %d entries for 3', async (count) => {
    const lying = ended(three, { count });
    expect(await read(lying)).toBe('entry: corrupt');
    // The real entries are counted, not the number.
    expect(await read(lying, { maxEntries: 2 })).toBe(TOO_MANY);
  });

  it('counts each archive for itself in one budget', async () => {
    const budget = budgetOf({ maxEntries: 3 });
    for (let i = 0; i < 2; i++) expect((await openArchive(three, budget)).entries).toHaveLength(3);
  });

  it('is the one the last of two end records names, counted as it is', async () => {
    expect(await read(joined(three, end(three)))).toEqual(THREE);
    // The first record tells the truth and the last one hides two entries, and the other way round.
    const hiding = end(ended(three, { count: 1 }));
    expect(await read(joined(three, hiding))).toBe('entry: corrupt');
    expect(await read(joined(three, hiding), { maxEntries: 2 })).toBe(TOO_MANY);
    expect(await read(joined(ended(three, { count: 1 }), end(three)))).toEqual(THREE);
    // Two whole archives: the offsets of the second are true only when they are moved.
    const other = archive([good]);
    expect(await read(joined(other, three))).toBe('entry: corrupt');
  });

  it('is found behind other data only when the offsets are true', async () => {
    const before = utf8('#!/bin/sh\n');
    expect(await read(joined(before, archive([good])))).toBe('entry: corrupt');
    const moved = joined(before, archive([good]));
    const at = directoryAt(moved) + before.length;
    new DataView(moved.buffer).setUint32(at + 42, before.length, true);
    expect(await read(ended(moved, { at }))).toEqual([GOOD]);
  });

  it('is refused when it, or the end record, is broken', async () => {
    const at = directoryAt(three);
    const broken = three.slice();
    // The signature of the second of three headers of 46 bytes and a name of 5.
    broken[at + 51] = 0;
    expect(await read(broken)).toBe('entry: corrupt');
    expect(await read(joined(three, utf8('after')))).toBe('entry: corrupt');
    expect(await read(ended(three, { at: 0xfffffff0 }))).toBe('entry: corrupt');
    expect(await read(joined(three.subarray(0, at + 60), end(three)))).toBe('entry: corrupt');
    for (const none of [new Uint8Array(), utf8('PK\x03\x04'), new Uint8Array(100)])
      expect(await read(none)).toBe('entry: corrupt');
  });

  it('with strong encryption is an encrypted archive', async () => {
    expect(await read(archive([good, { ...good, name: 'b', flags: 0x41 }]))).toBe(
      'entry: encrypted',
    );
  });
});

const u16 = (n: number) => Uint8Array.of(n & 0xff, n >>> 8);
const u32 = (n: number) => joined(u16(n % 0x10000), u16(Math.floor(n / 0x10000)));
const u64 = (n: number) => joined(u32(n % 2 ** 32), u32(Math.floor(n / 2 ** 32)));

/** An archive of one entry whose directory header has these extra fields. */
function withExtra(entry: Entry, extra: Uint8Array): { bytes: Uint8Array; at: number } {
  const plain = archive([entry]);
  const at = directoryAt(plain);
  const header = plain.slice(at, plain.length - 22);
  new DataView(header.buffer).setUint16(30, extra.length, true);
  return { bytes: joined(plain.subarray(0, at), header, extra, end(plain)), at };
}

/** `good` with every number that zip64 can hold only in its zip64 fields. */
function zip64({ size = 10, packed = 10, offset = 0, count = 1, fields = 3 } = {}): Uint8Array {
  const values = joined(...[size, packed, offset].slice(0, fields).map(u64));
  const { bytes, at } = withExtra(good, joined(u16(1), u16(values.length), values));
  const view = new DataView(bytes.buffer);
  for (const field of [20, 24, 42]) view.setUint32(at + field, 0xffffffff, true);
  const listed = bytes.subarray(0, bytes.length - 22);
  const record = joined(
    ...[u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0)],
    ...[u64(count), u64(count), u64(listed.length - at), u64(at)],
  );
  const locator = joined(u32(0x07064b50), u32(0), u64(listed.length), u32(1));
  const last = joined(u32(0x06054b50), u32(0), new Uint8Array(12).fill(0xff), u16(0));
  return joined(listed, record, locator, last);
}

describe('zip64 and other extra fields', () => {
  it('are read, and believed no more than the plain ones', async () => {
    expect(await read(zip64())).toEqual([GOOD]);
    const bad = [[GOOD[0], 'entry: corrupt']];
    expect(await read(zip64({ size: 9 }))).toEqual(bad);
    expect(await read(zip64({ size: 11 }))).toEqual(bad);
    expect(await read(zip64({ packed: 2 ** 40 }))).toEqual(bad);
    expect(await read(zip64({ offset: 2 ** 40 }))).toEqual(bad);
    expect(await read(zip64({ offset: 2 ** 63 }))).toEqual(bad);
    expect(await read(zip64({ size: 2 ** 40 }))).toBe(TOO_LARGE);
    expect(await read(zip64({ size: 2 ** 63 }))).toBe(TOO_LARGE);
    expect(await read(zip64({ count: 2 }))).toBe('entry: corrupt');
    expect(await read(zip64({ count: 2 ** 63 }))).toBe('entry: corrupt');
    expect(await read(zip64({ fields: 2 }))).toBe('entry: corrupt');
  });

  it('may hold the name in Unicode, believed when its checksum is that of the plain name', async () => {
    const field = (crc: number) => {
      const name = utf8('Käufer.csv');
      return joined(u16(0x7075), u16(5 + name.length), Uint8Array.of(1), u32(crc), name);
    };
    const nameWith = async (extra: Uint8Array) =>
      (await openArchive(withExtra(good, extra).bytes, budgetOf())).entries[0]?.name;
    expect(await nameWith(field(crc32('good.csv')))).toBe('Käufer.csv');
    expect(await nameWith(field(1))).toBe('good.csv');
  });

  it('refuse the archive when they are longer than their room', async () => {
    const { bytes } = withExtra(good, joined(u16(9), u16(100)));
    expect(await read(bytes)).toBe('entry: corrupt');
  });
});

describe('unpack', () => {
  const text = 'Name,Town\r\n'.repeat(10_000);
  const large = zipped([
    ['a.csv', text],
    ['b.csv', text],
  ]);

  it('gives only the beginning when asked to, and takes the bytes once', async () => {
    const budget = budgetOf({ maxUnpackedBytes: 2 * text.length });
    const opened = await openArchive(large, budget);
    const [a, b] = opened.entries;
    if (!a || !b) throw new Error('two entries');
    expect(budget.left.bytes).toBe(2 * text.length);
    expect(await contentOf(opened, a, 100)).toBe(text.slice(0, 100));
    const looked = 2 * text.length - budget.left.bytes;
    expect(looked).toBeGreaterThanOrEqual(100);
    expect(looked).toBeLessThan(text.length);
    expect(await contentOf(opened, a, 0)).toBe('');
    expect(await contentOf(opened, a)).toBe(text);
    expect(await contentOf(opened, a)).toBe(text);
    expect(await contentOf(opened, a, 2 * text.length)).toBe(text);
    expect(budget.left.bytes).toBe(text.length);
    expect(await contentOf(opened, b)).toBe(text);
    expect(budget.left.bytes).toBe(0);
  });

  it('stops when something else has used the budget since the archive was opened', async () => {
    const budget = budgetOf({ maxUnpackedBytes: 2 * text.length });
    const opened = await openArchive(large, budget);
    budget.takeBytes(text.length + 1);
    const [a, b] = opened.entries;
    if (!a || !b) throw new Error('two entries');
    expect(await contentOf(opened, a)).toBe(TOO_LARGE);
    await expect(openArchive(large, budget)).rejects.toThrow('unpacked_too_large');
  });

  it('takes no more for a lying entry than it declares, a look included', async () => {
    const budget = budgetOf();
    const opened = await openArchive(hostile['declares-10'](), budget);
    const [bomb] = opened.entries;
    if (!bomb) throw new Error('one entry');
    expect(await contentOf(opened, bomb, 5)).toBe('entry: corrupt');
    expect(await contentOf(opened, bomb, 4_100)).toBe('entry: corrupt');
    expect(budget.limits.maxUnpackedBytes - budget.left.bytes).toBe(10);
  });

  it('takes for a look at a stored entry only what was looked at', async () => {
    const budget = budgetOf({ maxUnpackedBytes: text.length });
    const taken = () => text.length - budget.left.bytes;
    const opened = await openArchive(archive([{ name: 'a.csv', data: utf8(text) }]), budget);
    const [entry] = opened.entries;
    if (!entry) throw new Error('one entry');
    expect(await contentOf(opened, entry, 100)).toBe(text.slice(0, 100));
    expect(taken()).toBe(100);
    expect(await contentOf(opened, entry, 40)).toBe(text.slice(0, 40));
    expect(taken()).toBe(100);
    expect(await contentOf(opened, entry)).toBe(text);
    expect(taken()).toBe(text.length);
  });

  it('looks at a stored entry without its end, whose checksum is then not known', async () => {
    const opened = await openArchive(hostile['crc-wrong'](), budgetOf());
    const [entry] = opened.entries;
    if (!entry) throw new Error('one entry');
    expect(await contentOf(opened, entry, 2)).toBe('No');
    expect(await contentOf(opened, entry)).toBe('entry: corrupt');
  });
});

describe('memory: a 400 MB bomb with maxUnpackedBytes 10 MB, and long names', () => {
  let dir = '';
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'intake-archive-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const packed = repeatedly('Name\r\n', `${'x'.repeat(98)}\r\n`.repeat(10_000), 400);
  /** Unpacks an archive of one entry in a process of its own. */
  function peakOf(entry: Partial<Entry>, most: number) {
    const path = join(dir, 'bomb.zip');
    writeFileSync(path, archive([{ name: 'bomb.csv', packed, ...entry }]));
    const script = fileURLToPath(new URL('./archive-peak.ts', import.meta.url));
    const run = spawnSync('node', [script, path, String(most)], { encoding: 'utf8' });
    // A late error of a stream would end the process with another status.
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
    const holds = entry.packed ?? packed;
    console.log(
      `peak: holds ${holds.size}, declares ${entry.declared ?? holds.size}: ${run.stdout.trim()}`,
    );
    return JSON.parse(run.stdout) as { end: string; taken: number; raisedMb: number };
  }

  it.each([
    ['is honest', undefined, 'unpacked_too_large', 0],
    ['declares 10 bytes', 10, 'corrupt', 10],
    ['declares all the budget has', 10 * MB, 'corrupt', 10 * MB],
  ])('stays within 40 MB when it %s', (_what, declared, end, taken) => {
    const peak = peakOf(declared === undefined ? {} : { declared }, 10 * MB);
    expect(peak).toMatchObject({ end, taken });
    expect(peak.raisedMb).toBeLessThan(40);
  });

  it('lists 13 MB of names, all backslashes, in a heap of 128 MB', () => {
    const path = join(dir, 'names.zip');
    const name = new Uint8Array(65_500).fill(0x5c);
    writeFileSync(path, archive(Array.from({ length: 200 }, () => ({ name }))));
    const script = fileURLToPath(new URL('./archive-peak.ts', import.meta.url));
    const args = ['--max-old-space-size=128', script, path, '0'];
    const run = spawnSync('node', args, { encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout)).toMatchObject({ end: 'read', taken: 0 });
  });

  it('would be seen: 100 MB that are allowed raise the peak by at least as much', () => {
    const allowed = repeatedly('', 'x'.repeat(MB), 100);
    const peak = peakOf({ packed: allowed }, 100 * MB);
    expect(peak).toMatchObject({ end: 'read', taken: 100 * MB });
    expect(peak.raisedMb).toBeGreaterThan(95);
    // And no more: the pieces are not held beside the whole, which took 200 MB.
    expect(peak.raisedMb).toBeLessThan(150);
  });
});
