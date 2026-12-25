// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { crc32, deflateRawSync, gzipSync as gzipByNode } from 'node:zlib';
import {
  Gunzip,
  gzipSync,
  Inflate,
  strToU8,
  Zip,
  ZipDeflate,
  type ZipInputFile,
  zipSync,
} from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import { downloadReport } from '../src/report.ts';
import { readReportFile } from '../src/report-file.ts';
import { gunzipLimited, MAX_UNPACKED_BYTES, unzipSingle } from '../src/unpack.ts';
import { BASE_CONTEXT as CTX, runFixtures } from './fixtures.ts';

runFixtures('downloadReport', downloadReport, accountOf);

const INPUT = { level: 'campaign' as const, from: '2027-01-02', to: '2027-01-04' };
const HEAD =
  '"TimePeriod","AccountId","CampaignId","Spend","Impressions","Clicks","ConversionsQualified","Revenue"\n';
const ROW = {
  day: '2027-01-04',
  account: '9000000101',
  id: '9000000301',
  spend: '12.50',
  impressions: '400',
  clicks: '31',
  leads: '4.00',
  value: '900.00',
};
const row = (change: Partial<typeof ROW> = {}) =>
  `${Object.values({ ...ROW, ...change })
    .map((value) => `"${value}"`)
    .join(',')}\n`;
const zip = (text: string) => zipSync({ 'report.csv': strToU8(text) });
const read = (...rows: string[]) => readReportFile(zip(HEAD + rows.join('')), CTX, INPUT);
const unreadable = (field: string | null) => ({
  ok: false,
  error: { class: 'unknown', code: 'report_unreadable', field, outcome: 'unknown' },
});

/** As a packer writes that does not know the sizes beforehand: they stand behind the file. */
function zipOf(write: (packer: Zip) => void): Uint8Array {
  const parts: Uint8Array[] = [];
  const packer = new Zip((error, part) => {
    if (error) throw error;
    parts.push(part);
  });
  write(packer);
  packer.end();
  return Uint8Array.from(Buffer.concat(parts));
}

const streamedZip = (bytes: Uint8Array) =>
  zipOf((packer) => {
    const file = new ZipDeflate('report.csv');
    packer.add(file);
    file.push(bytes, true);
  });

/** Packed by Node: fflate takes several times as long for a large file. */
const zipByNode = (bytes: Uint8Array) =>
  zipOf((packer) => {
    const file: ZipInputFile = {
      filename: 'report.csv',
      compression: 8,
      size: bytes.length,
      crc: crc32(bytes),
    };
    packer.add(file);
    file.ondata?.(null, deflateRawSync(bytes), true);
  });

afterEach(() => {
  vi.restoreAllMocks();
});

/** Counts what fflate gives out, and the largest part of it. */
function countOutput(kind: typeof Inflate | typeof Gunzip) {
  const given = { bytes: 0, largest: 0 };
  const push = kind.prototype.push;
  const seen = new WeakSet<object>();
  vi.spyOn(kind.prototype, 'push').mockImplementation(function (
    this: Inflate | Gunzip,
    chunk,
    final,
  ) {
    if (!seen.has(this)) {
      seen.add(this);
      const { ondata } = this;
      this.ondata = (part, last) => {
        given.bytes += part.length;
        given.largest = Math.max(given.largest, part.length);
        ondata(part, last);
      };
    }
    push.call(this, chunk, final);
  });
  return given;
}

describe('a file that grows too large', () => {
  const zeros = new Uint8Array(65 * 1024 * 1024);
  // Once for all cases, outside their time: packing is not what they prove.
  const packed = zipByNode(zeros);
  const packedGzip = gzipByNode(zeros);

  it('is left while unpacking: a zip', () => {
    expect(packed.length).toBeLessThan(100_000);
    const given = countOutput(Inflate);
    expect(readReportFile(packed, CTX, INPUT)).toMatchObject({
      ok: false,
      error: { class: 'unknown', code: 'report_too_large', field: null, outcome: 'unknown' },
    });
    expect(given.bytes).toBeGreaterThan(MAX_UNPACKED_BYTES);
    expect(given.bytes).toBeLessThanOrEqual(MAX_UNPACKED_BYTES + given.largest);
    expect(given.largest).toBeLessThanOrEqual(5 * 1024 * 1024);
  });

  it('is left while unpacking: a GZip', () => {
    const given = countOutput(Gunzip);
    expect(gunzipLimited(packedGzip, MAX_UNPACKED_BYTES)).toBe('too_large');
    expect(given.bytes).toBeGreaterThan(MAX_UNPACKED_BYTES);
    expect(given.bytes).toBeLessThanOrEqual(MAX_UNPACKED_BYTES + given.largest);
    expect(given.largest).toBeLessThanOrEqual(5 * 1024 * 1024);
  });

  it('stops far before the end of a much larger one', () => {
    const given = countOutput(Inflate);
    expect(unzipSingle(packed, 1000)).toBe('too_large');
    expect(given.bytes).toBe(given.largest);
  });

  it('has exactly the limit, or one byte more', () => {
    const bytes = randomBytes(10_000);
    const files = [zipSync({ a: bytes }), zipSync({ a: [bytes, { level: 0 }] })];
    for (const file of files) {
      expect(unzipSingle(file, 10_000)).toEqual(Uint8Array.from(bytes));
      expect(unzipSingle(file, 9_999)).toBe('too_large');
    }
    expect(gunzipLimited(gzipSync(bytes), 10_000)).toEqual(Uint8Array.from(bytes));
    expect(gunzipLimited(gzipSync(bytes), 9_999)).toBe('too_large');
  });
});

describe('a file that is not whole', () => {
  const text =
    HEAD + Array.from({ length: 300 }, (_, i) => row({ id: `90000${i + 1000}` })).join('');
  const whole = strToU8(text);

  it.each([
    ['a zip', zipSync({ a: whole }), unzipSingle],
    ['a zip that is not packed', zipSync({ a: [whole, { level: 0 }] }), unzipSingle],
    ['a zip with its sizes behind the file', streamedZip(whole), unzipSingle],
    ['a GZip', gzipSync(whole), gunzipLimited],
  ])('%s, cut at every tenth byte, never throws and is never taken', (_, packed, unpack) => {
    expect(unpack(packed, MAX_UNPACKED_BYTES)).toEqual(whole);
    for (let length = 0; length < packed.length; length += 10) {
      expect(unpack(packed.slice(0, length), MAX_UNPACKED_BYTES), `${length}`).toBe('unreadable');
    }
  });

  it('cut at every tenth byte is an error of the operation too, never fewer rows', () => {
    const packed = zip(text);
    for (let length = 0; length < packed.length; length += 10) {
      const answer = readReportFile(packed.slice(0, length), CTX, INPUT);
      expect(answer, `${length}`).toMatchObject(unreadable(null));
    }
  });

  it('with one wrong byte is noticed by its sum', () => {
    const packed = zipSync({ a: [whole, { level: 0 }] });
    packed[5000] = (packed[5000] as number) ^ 1;
    expect(unzipSingle(packed, MAX_UNPACKED_BYTES)).toBe('unreadable');
    const zipped = gzipSync(whole);
    zipped[zipped.length - 6] = (zipped[zipped.length - 6] as number) ^ 1;
    expect(gunzipLimited(zipped, MAX_UNPACKED_BYTES)).toBe('unreadable');
  });

  it('that claims to be smaller than it is, is not cut to that size', () => {
    const packed = zip(text);
    const list = Buffer.from(packed).indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    new DataView(packed.buffer).setUint32(list + 24, HEAD.length, true);
    expect(readReportFile(packed, CTX, INPUT)).toMatchObject(unreadable(null));
  });

  it('in an unknown packing is refused', () => {
    const packed = zip(text);
    const list = Buffer.from(packed).indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    new DataView(packed.buffer).setUint16(list + 10, 12, true);
    expect(unzipSingle(packed, MAX_UNPACKED_BYTES)).toBe('unreadable');
  });

  it('is read from a view, not from the memory behind it', () => {
    const packed = zip(text);
    const memory = new Uint8Array(packed.length + 20).fill(7);
    memory.set(packed, 10);
    expect(unzipSingle(memory.subarray(10, 10 + packed.length), MAX_UNPACKED_BYTES)).toEqual(whole);
  });
});

it('a GZip made of several, one behind the other, is read whole', () => {
  const texts = [9_000, 3, 0, 20_000].map((length) => Uint8Array.from(randomBytes(length)));
  const packed = Uint8Array.from(Buffer.concat(texts.map((part) => gzipSync(part))));
  expect(gunzipLimited(packed, MAX_UNPACKED_BYTES)).toEqual(Uint8Array.from(Buffer.concat(texts)));
  const sumAt = gzipSync(texts[0] as Uint8Array).length - 8;
  packed[sumAt] = (packed[sumAt] as number) ^ 1;
  expect(gunzipLimited(packed, MAX_UNPACKED_BYTES)).toBe('unreadable');
});

describe('the table', () => {
  it('without a line is not "no rows"', () => {
    for (const text of ['', '\n\n', '\uFEFF']) {
      expect(readReportFile(zip(text), CTX, INPUT), text).toMatchObject(unreadable(null));
    }
  });

  it('reads line ends of Windows and passes over empty lines', () => {
    const answer = readReportFile(zip(`${HEAD}${row()}\n`.replaceAll('\n', '\r\n')), CTX, INPUT);
    expect(answer).toMatchObject({ ok: true, value: [{ spendMinor: 1250, valueMinor: 90000 }] });
  });

  it('with a column twice is refused by its name', () => {
    const text = `${HEAD.trim()},"Spend"\n${row().trim()},"0"\n`;
    expect(readReportFile(zip(text), CTX, INPUT)).toMatchObject(unreadable('Spend'));
  });

  it.each([
    ['too few values', '"2027-01-04","9000000101"\n'],
    ['too many values', `${row().trim()},"1"\n`],
    ['a quote that stays open', '"2027-01-04\n'],
    ['a value without an end', row({ value: '9'.repeat(100_000) })],
    ['a line of a footer', '"© Example"\n'],
  ])('with %s in a row is refused', (_, line) => {
    expect(read(row(), line)).toMatchObject(unreadable(null));
  });
});

describe('a row', () => {
  it.each([
    ['Spend', { spend: '-1.00' }],
    ['Spend', { spend: ' 1.00' }],
    ['Spend', { spend: '1e3' }],
    ['Spend', { spend: '1234,567' }],
    ['Spend', { spend: '1,2345' }],
    ['Spend', { spend: '90,071,992,547,409.92' }],
    ['Impressions', { impressions: '400.5' }],
    ['Impressions', { impressions: 'n/a' }],
    ['Clicks', { clicks: '-' }],
    ['ConversionsQualified', { leads: '4%' }],
    ['Revenue', { value: '.5' }],
    ['TimePeriod', { day: '' }],
    ['TimePeriod', { day: '1/4/2027' }],
    ['TimePeriod', { day: '2027-01-03 00:00' }],
    ['AccountId', { account: '' }],
    ['CampaignId', { id: '0' }],
    ['CampaignId', { id: '' }],
    ['CampaignId', { id: '9,000,000,301' }],
  ])('is refused for its %s, never dropped: %j', (column, change) => {
    expect(read(row(), row(change))).toMatchObject(unreadable(column));
  });

  it('without an account that can be read is refused, also when the context has none', () => {
    const response = (account: string) => ({
      status: 200,
      headers: {},
      body: zip(HEAD + row() + row({ account })),
    });
    const input = { ...INPUT, downloadUrl: 'https://example.blob.core.windows.net/a' };
    for (const accountId of [null, undefined, CTX.accountId]) {
      const ctx = { ...CTX, accountId } as typeof CTX;
      for (const account of ['oops', '', '0', '--']) {
        const packed = zip(HEAD + row({ account }));
        expect(readReportFile(packed, ctx, INPUT)).toMatchObject(unreadable('AccountId'));
        expect(downloadReport.parse(ctx, input, response(account))).toMatchObject(
          unreadable('AccountId'),
        );
      }
    }
  });

  it('on a day that does not exist is refused', () => {
    const packed = zip(HEAD + row({ day: '2027-02-30' }));
    const range = { ...INPUT, from: '2027-02-01', to: '2027-03-31' };
    expect(readReportFile(packed, CTX, range)).toMatchObject(unreadable('TimePeriod'));
  });

  it('takes a comma between thousands in every column', () => {
    const line = row({
      spend: '1,234.5',
      impressions: '1,234.00',
      leads: '1,234.50',
      value: '1,000',
    });
    expect(read(line)).toMatchObject({
      ok: true,
      value: [{ spendMinor: 123450, impressions: 1234, leads: 1235, valueMinor: 100000 }],
    });
  });
});

describe('rows of one day and object', () => {
  it('are added up without losing a cent or a part of a lead', () => {
    const lines = Array.from({ length: 1000 }, () => row({ spend: '0.29', leads: '0.1005' }));
    // As numbers with a point both sums go wrong; 100.5 leads are 101.
    expect(read(...lines)).toEqual({
      ok: true,
      value: [
        {
          day: '2027-01-04',
          level: 'campaign',
          id: '9000000301',
          spendMinor: 29_000,
          impressions: 400_000,
          clicks: 31_000,
          leads: 101,
          valueMinor: 90_000_000,
        },
      ],
    });
  });

  it('are not mixed with those of another day', () => {
    const answer = read(row(), row({ day: '2027-01-03' }), row());
    expect(answer).toMatchObject({
      ok: true,
      value: [
        { day: '2027-01-04', spendMinor: 2500 },
        { day: '2027-01-03', spendMinor: 1250 },
      ],
    });
  });

  it('are refused when the sum is no longer exact', () => {
    const line = row({ spend: '90,071,992,547,409.91' });
    expect(read(line)).toMatchObject({ value: [{ spendMinor: Number.MAX_SAFE_INTEGER }] });
    expect(read(line, row({ spend: '0.01' }))).toMatchObject(unreadable('Spend'));
  });
});

it('a line of commas alone is as long as its bytes, and refused before it is read', () => {
  const commas = ','.repeat(300_000);
  // `TimePeriod` would be named if the head had been read.
  expect(readReportFile(zip(commas), CTX, INPUT)).toMatchObject(unreadable(null));
  expect(read(`${commas}\n`)).toMatchObject(unreadable(null));
});

it('a row goes on over a line break between quotation marks, and is as long as all its lines', () => {
  const part = `${','.repeat(60_000)}"\n"`;
  // `TimePeriod` would be named if this head had been read.
  expect(readReportFile(zip(`${part.repeat(3)}\n`), CTX, INPUT)).toMatchObject(unreadable(null));
  const short = `"Note\nof two lines",${HEAD}"x\ny",${row()}`;
  expect(readReportFile(zip(short), CTX, INPUT)).toMatchObject({ value: [{ spendMinor: 1250 }] });
});
