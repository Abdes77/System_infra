// T11FS15ab: what an export slice holds at once, without measuring megabytes. `LineBuffer` and
// `tarEntryPieces` give the bytes the archive had before (one string of all rows, one copy with the
// header: `entryOfBefore` below keeps that code), for big integers, binary, null, long text and
// characters outside ASCII. In a whole export the rows never leave the read transaction of their
// page, an entry reaches the writer in pieces, the file is byte for byte that of the old code, and
// a slice that stops between two pieces of an entry and is resumed writes the same file.
import { gzipSync } from 'node:zlib';
import { getTenantDb, type Row } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createExportRunner,
  type ExportSource,
  exportTableNames,
  liveSource,
  tableShape,
} from '../../src/lifecycle/export.ts';
import { jsonLines, jsonText, LINE_CHUNK_BYTES, LineBuffer } from '../../src/lifecycle/jsonl.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { tarEntry, tarEntryPieces } from '../../src/lifecycle/tar.ts';
import { inTenant, newTenant, stubStores } from './delete-support.ts';
import { exportedFile, readArchive, runExport } from './export-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** Every append of the writer: the entry it belongs to, its place in that entry and its bytes. */
interface Append {
  entry: string;
  piece: number;
  size: number;
}
const seen = vi.hoisted(() => ({
  appends: [] as Append[],
  /** Called before the bytes are handed on; a throw is a slice that dies there. */
  before: null as null | ((append: Append) => void),
}));

vi.mock('../../src/lifecycle/writer.ts', async (original) => {
  const real = await original<typeof import('../../src/lifecycle/writer.ts')>();
  return {
    ...real,
    async openWriter(...args: Parameters<typeof real.openWriter>) {
      const writer = await real.openWriter(...args);
      let entry = '';
      let piece = 0;
      return {
        ...writer,
        async append(bytes: Uint8Array) {
          const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          if (data.toString('latin1', 257, 262) === 'ustar') {
            entry = data.toString('utf8', 0, 100).replace(/\0.*$/s, '');
            piece = 0;
          } else piece += 1;
          const append = { entry, piece, size: bytes.byteLength };
          seen.before?.(append);
          seen.appends.push(append);
          await writer.append(bytes);
        },
      };
    },
  };
});

const BLOCK = 512;
const OTHER_TEXT =
  'Zoë, Ünïcode, 日本語, العربية, עברית, 🧾👩‍👩‍👧, "quoted" \\ back\u2028line\n\tnext';

/**
 * The tar entry of `rows` as the export built it before T11FS15ab, kept as the reference: every
 * line in one string, that string as bytes, and those bytes copied behind their header.
 */
function entryOfBefore(name: string, rows: Row[], mtime: number): Buffer {
  const data = Buffer.from(rows.map((row) => `${jsonText(row)}\n`).join(''), 'utf8');
  const header = tarEntry(name, data, mtime).subarray(0, BLOCK);
  const pad = (BLOCK - (data.byteLength % BLOCK)) % BLOCK;
  return Buffer.concat([header, data, Buffer.alloc(pad)]);
}

/** Text of `length` characters that does not repeat, so a piece out of place shows. */
const longText = (seed: string, length: number): string => {
  let text = '';
  for (let i = 0; text.length < length; i++) text += `${seed} ${i} é漢 `;
  return text.slice(0, length);
};

const rows: Row[] = [
  { id: 1, big: 9_007_199_254_740_993n, negative: -(2n ** 63n), none: null },
  { bytes: Buffer.from([0, 255, 10, 13, 128]), view: new Uint8Array([1, 2, 3]), empty: '' },
  { text: OTHER_TEXT, lone: '\ud800', nested: { list: [1n, null, { b: Buffer.from('é') }] } },
  { at: new Date('2026-12-23T01:02:03.004Z'), gone: undefined, yes: true, n: 1.5e-9 },
  {},
  { long: longText('a', LINE_CHUNK_BYTES - 200_000) },
  { long: longText('b', 400_000) },
  { longer: longText('c', 2 * LINE_CHUNK_BYTES) },
  { after: 'the long line' },
];

describe('the lines of an entry in pieces', () => {
  const collect = (into: LineBuffer, some: Row[]): Buffer[] => {
    for (const row of some) into.add(row);
    return into.pieces();
  };

  it('are the bytes of the old code, whatever the rows hold', () => {
    const buffer = new LineBuffer();
    for (const some of [rows, [], rows.slice(0, 5), ...rows.map((row) => [row])]) {
      buffer.reset();
      const pieces = collect(buffer, some);
      const mtime = 1_766_400_000;
      const before = entryOfBefore('tenant/t/00001.jsonl', some, mtime);
      expect(Buffer.concat(pieces).equals(jsonLines(some))).toBe(true);
      expect(
        Buffer.concat(tarEntryPieces('tenant/t/00001.jsonl', pieces, mtime)).equals(before),
      ).toBe(true);
      expect(buffer.rows).toBe(some.length);
    }
  });

  it('fill a chunk to its last byte, and only a longer line is a piece of its own', () => {
    const line = (size: number): Row => ({ t: 'x'.repeat(size - 9) });
    expect(jsonLines([line(100)])).toHaveLength(100);
    const sizes = (some: Row[]) => collect(new LineBuffer(), some).map((p) => p.byteLength);
    const whole = LINE_CHUNK_BYTES;
    expect(sizes([line(whole - 100), line(100), line(50)])).toEqual([whole, 50]);
    expect(sizes([line(whole - 99), line(100)])).toEqual([whole - 99, 100]);
    expect(sizes([line(whole)])).toEqual([whole]);
    expect(sizes([line(50), line(whole + 1), line(60)])).toEqual([50, whole + 1, 60]);
  });

  it('use the same memory for the next entry', () => {
    const buffer = new LineBuffer();
    // 600,000 bytes each: one line per chunk, so three chunks.
    const some = ['a', 'b', 'c'].map((c) => ({ text: c.repeat(600_000) }));
    const first = collect(buffer, some).map((p) => p.buffer);
    buffer.reset();
    const second = collect(buffer, some).map((p) => p.buffer);
    expect(first).toHaveLength(3);
    expect(second.every((memory, i) => memory === first[i])).toBe(true);
  });
});

describe('an export of long rows', () => {
  const ENTRY_ROWS = 4;
  const PAGE_ROWS = 2;
  const START = new Date('2026-12-23T09:00:00.000Z');
  const MARK = 'zqrowmark';
  let tenantId = '';
  /** An export that nothing cut short: what the cases below hold another file against. */
  let whole: Buffer;
  /** The answers of `read` that held a value of a planted row. */
  let leaked = 0;
  let largestPage = 0;

  /** The live database, its reads watched: what leaves a transaction and what a query gives. */
  const watched: ExportSource = {
    ...liveSource,
    tenantDb: (id, state) => {
      const db = liveSource.tenantDb(id, state, newId());
      return {
        async read(fn) {
          const answer = await db.read((tx) =>
            fn({
              ...tx,
              query: async (text, params) => {
                const page = await tx.query(text, params);
                if (page.some((r) => String(r.content_type).includes(MARK))) {
                  largestPage = Math.max(largestPage, page.length);
                }
                return page as never;
              },
            }),
          );
          if (JSON.stringify(answer ?? null).includes(MARK)) leaked += 1;
          return answer;
        },
      };
    },
  };
  const runner = () =>
    createExportRunner({ pageRows: PAGE_ROWS, entryRows: ENTRY_ROWS, source: watched });

  async function exported(): Promise<Buffer> {
    const op = await createOperation(tenantId, 'export', { notBefore: START });
    expect((await runExport(op.id, { runner: runner(), start: START })).state).toBe('done');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    return exportedFile(op.id, store);
  }

  beforeAll(async () => {
    stubStores();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
      ),
    );
    ({ tenantId } = await newTenant('expiece', 'active'));
    // Ten rows in entries of 4, 4 and 2: of 700,000 characters, one longer than a chunk, some short.
    const lengths = [700_000, 700_000, 1_200_000, 50, 700_000, 60, 700_000, 700_000, 70, 80];
    await inTenant(tenantId, async (q) => {
      for (const [i, length] of lengths.entries()) {
        await q(
          `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
           values ($1::uuid, $2::uuid, $3, $4, 2147483647, $5)`,
          [tenantId, newId(), OTHER_TEXT, longText(`${MARK}${i}`, length), Buffer.from([0, i])],
        );
      }
    });
    whole = await exported();
  }, 60_000);

  beforeEach(() => {
    seen.appends.length = 0;
    seen.before = null;
    leaked = 0;
    largestPage = 0;
  });

  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it('lets no row out of the read of its page and hands an entry to the writer in pieces', async () => {
    await exported();
    expect(largestPage, 'the planted rows were read').toBe(PAGE_ROWS);
    expect(leaked, 'reads that handed rows out of their transaction').toBe(0);
    const entry = seen.appends.filter((a) => a.entry === 'tenant/files/00001.jsonl');
    expect(entry[0]).toMatchObject({ piece: 0, size: BLOCK });
    // Four lines of 0.7, 0.7, 1.2 and 0 million characters: none is copied together with another
    // it does not fit in a chunk with.
    const lines = entry.slice(1).map((a) => a.size);
    expect(lines.filter((size) => size >= BLOCK).length).toBeGreaterThanOrEqual(3);
    const total = lines.reduce((sum, size) => sum + size, 0);
    expect(Math.max(...lines)).toBeLessThan(total * 0.6);
    // Nothing but a line longer than a chunk is handed over in more than a chunk.
    const large = seen.appends.filter((a) => a.size > LINE_CHUNK_BYTES);
    expect(large).toHaveLength(1);
  });

  it('writes the file of the old code, byte for byte', async () => {
    const file = whole;
    const mtime = Math.floor(Date.parse(readArchive(file).manifest.exportedAt) / 1000);
    // The old code: all rows of an entry, one string, one buffer, one append, one gzip member.
    const members: Buffer[] = [];
    let ofFiles = 0;
    await getTenantDb(tenantId, 'admin').read(async (tx) => {
      for (const table of await exportTableNames(tx)) {
        const { key, columns } = await tableShape(tx, table);
        const list = (names: string[]) => names.map((n) => `"${n}"`).join(', ');
        const all = await tx.query(
          `select ${list(columns)} from tenant."${table}" order by ${list(key)}`,
        );
        for (let at = 0; at < all.length; at += ENTRY_ROWS) {
          const name = `tenant/${table}/${String(at / ENTRY_ROWS + 1).padStart(5, '0')}.jsonl`;
          members.push(gzipSync(entryOfBefore(name, all.slice(at, at + ENTRY_ROWS), mtime)));
          if (table === 'files') ofFiles += 1;
        }
      }
    });
    expect(ofFiles).toBe(3);
    const before = Buffer.concat(members);
    expect(file.subarray(0, before.length).equals(before)).toBe(true);
  });

  it('writes the same file when slices die between the pieces of an entry', async () => {
    const cuts = [
      ['tenant/files/00001.jsonl', 1],
      ['tenant/files/00001.jsonl', 3],
      ['tenant/files/00002.jsonl', 0],
      ['tenant/files/00002.jsonl', 2],
    ] as const;
    const left = new Set(cuts.map(([entry, piece]) => `${entry} ${piece}`));
    seen.before = (append) => {
      if (left.delete(`${append.entry} ${append.piece}`)) throw new Error('cut');
    };
    const resumed = await exported();
    expect([...left]).toEqual([]);
    expect(resumed.equals(whole)).toBe(true);
  });
});
