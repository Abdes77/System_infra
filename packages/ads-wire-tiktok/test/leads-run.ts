import { Inflate, strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { likelyRegion } from '../src/lead-region.ts';
import { listLeads } from '../src/leads.ts';
import regions from '../src/vendor/lead-region.json' with { type: 'json' };
import type { WireAnswer, WireContext, WireLead, WireRequest, WireResponse } from '../src/wire.ts';
import { expectRefusal } from './refusal.ts';
import { bytesOf } from './support.ts';

const FORM = '7400000000000000001';
const FROM = '2026-12-01T00:00:00.000Z';
const TASK = '7700000000000000001';
/** The cursor of the last file: after it nothing follows. */
const LAST = `file:us-eu-other:${TASK}`;
const LIMIT = 33_554_432;
const TIME = '2026-12-03 12:18:11(UTC+00:00)';

const ctx: WireContext = {
  accountId: '7000000000000000001',
  managerId: null,
  currency: 'USD',
  currencyDigits: 2,
  timeZone: 'America/New_York',
  identityId: null,
  now: '2026-12-22T00:00:00Z',
};
const stockholm = { ...ctx, timeZone: 'Europe/Stockholm', currency: 'SEK' };
const input = (cursor: string | null = null) => ({ formId: FORM, from: FROM, cursor });

const OWN = [
  'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name',
  'campaign_id,campaign_name,form_id,form_name',
].join(',');
const HEAD = `${OWN},Name,Email`;
/** A row of the file, without its line break. */
const line = (id: string, answers = 'Eva,eva@example.com', time = TIME) =>
  `${id},${time},1790000000000001,Ad,1790000000000002,Group,1790000000000003,Campaign,${FORM},Quote,${answers}`;
const file = (body: Uint8Array | string, status = 200): WireResponse => ({
  status,
  headers: {},
  body: typeof body === 'string' ? bytesOf(body) : body,
});
const json = (data: object, code = 0) => file(JSON.stringify({ code, message: 'OK', data }));
const csv = (...rows: string[]) => file([HEAD, ...rows, ''].join('\r\n'));

const read = (response: WireResponse, cursor = LAST, from = FROM) =>
  listLeads.parse(ctx, { formId: FORM, from, cursor }, response);
const leadsOf = (response: WireResponse): WireLead[] => {
  const answer = read(response);
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.value.items;
};
/** Class, code and field of an error; what else came, when it is none. */
const faultOf = (answer: WireAnswer<unknown>) =>
  answer.ok ? answer.value : [answer.error.class, answer.error.code, answer.error.field];

const UNREADABLE = ['unknown', 'answer_unreadable', null];
const lacks = (field: string) => ['unknown', 'answer_incomplete', field];
const regionOf = ({ headers }: WireRequest) => headers['x-lead-region'] ?? 'other';

/** Plays TikTok until the list ends: a file per region, each done after `waits` questions. */
function walk(own: WireContext, files: Record<string, WireResponse>, waits = 0) {
  const requests: string[] = [];
  const leads: WireLead[] = [];
  let cursor: string | null = null;
  let waited = 0;
  do {
    const request = listLeads.build(own, input(cursor));
    const region = regionOf(request);
    const taskId = `77${region.length}`;
    let response: WireResponse;
    if (request.method === 'GET') {
      requests.push(`${region} file`);
      expect(new URL(request.url).searchParams.get('task_id')).toBe(taskId);
      response = files[region] ?? csv();
    } else if (JSON.parse(request.body as string).task_id === undefined) {
      requests.push(`${region} make`);
      response = json({ status: 'CREATED', task_id: taskId });
    } else {
      requests.push(`${region} ask`);
      expect(JSON.parse(request.body as string).task_id).toBe(taskId);
      const status = waited < waits ? 'RUNNING' : 'SUCCEED';
      response = json({ status, task_id: taskId });
    }
    const answer = listLeads.parse(own, input(cursor), response);
    if (!answer.ok) throw new Error(answer.error.message);
    const { items, nextCursor } = answer.value;
    leads.push(...items);
    if (nextCursor === cursor) waited += 1;
    else waited = 0;
    cursor = nextCursor;
  } while (cursor !== null && requests.length < 50);
  expect(cursor).toBeNull();
  return { requests, leads, ids: leads.map(({ id }) => id) };
}

const NAME = 'lead_generation_0_2026-12-22.csv';
const zipOf = (text: string, level: 0 | 6 = 6) => zipSync({ [NAME]: strToU8(text) }, { level });
/** A zip of `size` zeros in one file, about a thousandth of that long. */
const bombOf = (size: number, lastByte = 0x30) => {
  const data = new Uint8Array(size).fill(0x30);
  data[size - 1] = lastByte;
  return zipSync({ [NAME]: data }, { level: 1 });
};
/** The zip with another unpacked size in both places that state it. */
function lie(zip: Uint8Array, size: number): Uint8Array {
  const copy = zip.slice();
  const view = new DataView(copy.buffer);
  const list = view.getUint32(copy.length - 6, true);
  expect(view.getUint32(list, true)).toBe(0x02014b50);
  view.setUint32(22, size, true);
  view.setUint32(list + 24, size, true);
  return copy;
}
/** Counts every byte that `Inflate` gives out. */
function countUnpacked(): { bytes: number } {
  const count = { bytes: 0 };
  const push = Inflate.prototype.push;
  const wrapped = new WeakSet<Inflate>();
  vi.spyOn(Inflate.prototype, 'push').mockImplementation(function (this: Inflate, chunk, final) {
    if (!wrapped.has(this)) {
      wrapped.add(this);
      const { ondata } = this;
      this.ondata = (part, last) => {
        count.bytes += part.length;
        ondata(part, last);
      };
    }
    push.call(this, chunk, final);
  });
  return count;
}

/** The tests of `listLeads`; `windowType` is `typeof window` where they are meant to run. */
export function registerLeadsTests(windowType: string): void {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs in the environment it is meant for', () => {
    expect(typeof window).toBe(windowType);
  });

  describe('the regions', () => {
    const three = {
      us: csv(line('7580000000000000101')),
      eu: csv(line('7580000000000000102'), line('7580000000000000103')),
      other: csv(line('7580000000000000104')),
    };

    it('brings the leads of all three, from an account in New York', () => {
      const { requests, ids } = walk(ctx, three);
      expect(requests).toEqual(
        ['us', 'eu', 'other'].flatMap((region) => [
          `${region} make`,
          `${region} ask`,
          `${region} file`,
        ]),
      );
      expect(ids).toEqual(['101', '102', '103', '104'].map((end) => `7580000000000000${end}`));
    });

    it('brings the same from an account in Stockholm, Europe first', () => {
      const { requests, ids } = walk(stockholm, three);
      expect(requests.map((text) => text.split(' ')[0])).toEqual(
        ['eu', 'us', 'other'].flatMap((region) => [region, region, region]),
      );
      expect(ids).toEqual(['102', '103', '101', '104'].map((end) => `7580000000000000${end}`));
    });

    it('goes on past regions without leads', () => {
      for (const region of ['us', 'eu', 'other']) {
        for (const own of [ctx, stockholm, { ...ctx, timeZone: 'Asia/Tokyo' }]) {
          expect(walk(own, { [region]: csv(line('7')) }).ids).toEqual(['7']);
        }
      }
      expect(walk(ctx, {}).ids).toEqual([]);
    });

    it.each([
      ['America/New_York', 'SEK', 'us'],
      ['Pacific/Honolulu', 'USD', 'us'],
      ['America/Phoenix', 'USD', 'us'],
      ['America/Toronto', 'USD', 'other'],
      ['Europe/Stockholm', 'USD', 'eu'],
      ['Europe/London', 'GBP', 'eu'],
      ['Europe/Zurich', 'CHF', 'eu'],
      ['Europe/Oslo', 'NOK', 'eu'],
      ['Atlantic/Canary', 'EUR', 'eu'],
      ['Asia/Nicosia', 'EUR', 'eu'],
      ['Europe/Istanbul', 'EUR', 'other'],
      ['Europe/Belgrade', 'EUR', 'other'],
      ['Etc/GMT+5', 'USD', 'us'],
      ['Etc/GMT-1', 'SEK', 'eu'],
      ['Etc/GMT', 'RON', 'eu'],
      ['Etc/GMT-9', 'JPY', 'other'],
      ['', 'USD', 'other'],
    ])('%s with %s begins with %s', (timeZone, currency, region) => {
      expect(likelyRegion({ timeZone, currency })).toBe(region);
      expect(regionOf(listLeads.build({ ...ctx, timeZone, currency }, input()))).toBe(region);
    });

    it('has only time zones that exist, each in one region', () => {
      const zones = [...regions.us.timeZones, ...regions.eu.timeZones];
      expect(new Set(zones).size).toBe(zones.length);
      for (const timeZone of zones) {
        expect(() => new Intl.DateTimeFormat('en', { timeZone }), timeZone).not.toThrow();
      }
    });
  });

  describe('the task', () => {
    it('gives the same cursor back while it waits', () => {
      const cursor = `ask:us:${TASK}`;
      for (const status of ['CREATED', 'RUNNING']) {
        expect(read(json({ status, task_id: TASK }), cursor)).toEqual({
          ok: true,
          value: { items: [], nextCursor: cursor },
        });
      }
      const { requests, ids } = walk(ctx, { eu: csv(line('7')) }, 3);
      expect(requests.filter((text) => text === 'eu ask')).toHaveLength(4);
      expect(ids).toEqual(['7']);
    });

    it('keeps every digit of a task id written as a number', () => {
      const made = read(file(`{"code":0,"data":{"task_id":${TASK}}}`), 'make:us-eu');
      expect(made.ok && made.value.nextCursor).toBe(`ask:us-eu:${TASK}`);
      const done = file(`{"code":0,"data":{"status":"SUCCEED","task_id":${TASK}}}`);
      const answer = read(done, `ask:us-eu:${TASK}`);
      expect(answer.ok && answer.value.nextCursor).toBe(`file:us-eu:${TASK}`);
    });

    it('that failed is transient, when made as well as when asked for', () => {
      for (const cursor of ['make:us-eu', `ask:us:${TASK}`]) {
        const answer = read(json({ status: 'FAILED', task_id: TASK }), cursor);
        expect(faultOf(answer)).toEqual(['transient', 'task_failed', null]);
      }
    });

    it.each<[string, string, object, string]>([
      ['made without an id', 'make:us-eu', { status: 'CREATED' }, 'task_id'],
      ['made with an empty id', 'make:us-eu', { status: 'CREATED', task_id: '' }, 'task_id'],
      ['without a status', `ask:us:${TASK}`, { task_id: TASK }, 'status'],
      ['with a new status', `ask:us:${TASK}`, { status: 'SOON', task_id: TASK }, 'status'],
      ['that is another one', `ask:us:${TASK}`, { status: 'RUNNING', task_id: '77' }, 'task_id'],
    ])('%s is an error', (_name, cursor, data, field) => {
      expect(faultOf(read(json(data), cursor))).toEqual(lacks(field));
    });
  });

  describe('the input', () => {
    it('needs a form', () => {
      const build = (formId: string | null) => () => listLeads.build(ctx, { ...input(), formId });
      expectRefusal(build(null), 'lead_form_missing', 'formId');
      expectRefusal(build(''), 'lead_form_missing', 'formId');
      expectRefusal(build('form 1'), 'id_invalid', 'formId');
    });

    it('needs a time that exists', () => {
      const build = (from: string) => () => listLeads.build(ctx, { ...input(), from });
      for (const from of ['', '2026-12-01', '2026-02-30T00:00:00Z', '2026-12-01T00:00:00', 'now']) {
        expectRefusal(build(from), 'day_invalid', 'from');
      }
      expectRefusal(build('2026-12-01T25:00:00Z'), 'day_invalid', 'from');
      expect(build('2026-12-01T00:00:00Z')).not.toThrow();
    });

    it('takes only cursors of its own', () => {
      const cursors = ['', 'make:us', 'make:us-us', 'make:us-xx', 'make:', `ask:us`, 'ask:us:'];
      cursors.push(
        `ask::${TASK}`,
        `file:eu-us-other-us:${TASK}`,
        'file:us:a%20b',
        `done:us:${TASK}`,
      );
      cursors.push(`make:us-eu:${TASK}`, `file:US:${TASK}`);
      for (const cursor of cursors) {
        expectRefusal(() => listLeads.build(ctx, input(cursor)), 'cursor', 'cursor');
      }
    });
  });

  describe('the file', () => {
    it('keeps quoted commas, quotes and line breaks of an answer', () => {
      const response = csv(
        line('7580000000000000001', '"Berg, Eva","say ""hi""\nand\r\nbye, all"'),
        line('7580000000000000002', 'Omar,omar@example.com'),
      );
      expect(leadsOf(response).map(({ id, fields }) => [id, fields])).toEqual([
        [
          '7580000000000000001',
          [
            { name: 'Name', value: 'Berg, Eva' },
            { name: 'Email', value: 'say "hi"\nand\r\nbye, all' },
          ],
        ],
        [
          '7580000000000000002',
          [
            { name: 'Name', value: 'Omar' },
            { name: 'Email', value: 'omar@example.com' },
          ],
        ],
      ]);
    });

    it('may begin with a byte order mark, and holds every alphabet', () => {
      const response = file(`\uFEFF${HEAD}\n${line('7', 'Åsa 李 🙂,x')}`);
      expect(leadsOf(response)[0]?.fields[0]).toEqual({ name: 'Name', value: 'Åsa 李 🙂' });
    });

    it('keeps ids of 19 digits, and no id for 0 or an empty cell', () => {
      const id = '6864523782069944581';
      const row = `${id},${TIME},1674635134905355123,,0,,,,${FORM},Quote,a,b`;
      expect(leadsOf(csv(row))).toMatchObject([
        { id, formId: FORM, campaignId: null, adGroupId: null, adId: '1674635134905355123' },
      ]);
    });

    it('makes a field of every column that is not TikTok’s own', () => {
      const head = `${OWN},Name,Name,ad_name,,Lead ID`;
      const row = line('7', 'first,second,my own ad name,,x');
      expect(leadsOf(file(`${head}\n${row}\n`))[0]?.fields).toEqual([
        { name: 'Name', value: 'first' },
        { name: 'Name', value: 'second' },
        { name: 'ad_name', value: 'my own ad name' },
        { name: '', value: '' },
        { name: 'Lead ID', value: 'x' },
      ]);
    });

    it('finds the columns by name in any order', () => {
      const head = 'Name,campaign_id,ad_id,adgroup_id,created_time,lead id';
      const [lead] = leadsOf(file(`${head}\nEva,3,1,2,${TIME},7\n`));
      expect(lead).toEqual({
        id: '7',
        formId: FORM,
        at: '2026-12-03T12:18:11.000Z',
        campaignId: '3',
        adGroupId: '2',
        adId: '1',
        fields: [{ name: 'Name', value: 'Eva' }],
        clickId: null,
        test: false,
      });
    });

    it('drops only what is older than from, and a lead of the same second is not', () => {
      const rows = ['12:18:10', '12:18:11', '12:18:12'].map((time, i) =>
        line(String(i + 1), 'a,b', `2026-12-03 ${time}(UTC+00:00)`),
      );
      const ids = (from: string) => {
        const answer = read(csv(...rows), LAST, from);
        return answer.ok && answer.value.items.map(({ id }) => id);
      };
      expect(ids('2026-12-03T12:18:11.700Z')).toEqual(['2', '3']);
      expect(ids('2026-12-03T13:18:12+01:00')).toEqual(['3']);
      expect(ids('2026-12-04T00:00:00Z')).toEqual([]);
    });

    it.each([
      '2026-12-03 12:18:11',
      '2026-12-03 12:18:11(UTC+01:00)',
      '2026-12-03T12:18:11(UTC+00:00)',
      '2026-02-30 12:18:11(UTC+00:00)',
      '2026-12-03 24:00:00(UTC+00:00)',
      '1764764291',
      '',
    ])('is an error with the time "%s"', (time) => {
      expect(faultOf(read(csv(line('7', 'a,b', time))))).toEqual(lacks('created_time'));
    });

    it('is an error with an id that is none, and names the row', () => {
      for (const id of ['', '0', '6.8645E+18', '-7', ' 7']) {
        const answer = read(csv(line('7'), line(id)));
        expect(faultOf(answer)).toEqual(lacks('lead id'));
        expect(!answer.ok && answer.error.message).toContain('Lead 2 ');
      }
      for (const [name, id] of [
        ['ad_id', '1790000000000001'],
        ['adgroup_id', '1790000000000002'],
        ['campaign_id', '1790000000000003'],
      ] as const) {
        const answer = read(csv(line('7').replace(id, '1.79E+15')));
        expect(faultOf(answer)).toEqual(lacks(name));
      }
    });

    it.each(['lead id', 'created_time', 'ad_id', 'adgroup_id', 'campaign_id'])(
      'is an error without the column %s',
      (name) => {
        const text = [HEAD, line('7')].join('\n').replace(name, 'other');
        expect(faultOf(read(file(text)))).toEqual(lacks(name));
      },
    );

    it.each<[string, WireResponse, unknown[]]>([
      ['nothing', file(''), lacks('lead id')],
      ['a byte order mark only', file('\uFEFF'), lacks('lead id')],
      ['a text', file('file not exist'), lacks('lead id')],
      ['a page of HTML', file('<html>\n<body>busy</body>\n</html>'), lacks('lead id')],
      ['an error in JSON', json({}, 40001), ['permission', '40001', null]],
      ['JSON that says success', json({}), lacks('the file')],
      ['JSON after a line break', file('\n{"code":50000}'), ['transient', '50000', null]],
      ['a text with status 500', file('busy', 500), ['transient', 'http_500', null]],
      [
        'leads with status 500',
        { ...csv(line('7')), status: 500 },
        ['transient', 'http_500', null],
      ],
      ['a row too short', csv(line('7'), line('8', 'a')), UNREADABLE],
      ['a row too long', csv(line('7', 'a,b,c')), UNREADABLE],
      ['a text after the leads', csv(line('7'), 'failed to download.'), UNREADABLE],
      ['a quote left open', csv(line('7', 'a,"b')), UNREADABLE],
      ['bytes that are no UTF-8', file(new Uint8Array([0xff, 0xfe, 0x6c, 0])), UNREADABLE],
    ])('is an error when it is %s', (_name, response, fault) => {
      expect(faultOf(read(response))).toEqual(fault);
    });

    it('brings 12,000 leads whole and in order, as CSV and as a zip', () => {
      const ids = Array.from({ length: 12_000 }, (_, i) =>
        String(7_580_000_000_000_000_000n + BigInt((i * 7_919) % 12_000)),
      );
      const text = [HEAD, ...ids.map((id, i) => line(id, `"Person, ${i}","${i}\nlines"`)), ''];
      for (const body of [text.join('\n'), zipOf(text.join('\n'))]) {
        const { leads, ids: found } = walk(ctx, { eu: file(body) });
        expect(found).toEqual(ids);
        expect(leads.at(-1)?.fields).toEqual([
          { name: 'Name', value: 'Person, 11999' },
          { name: 'Email', value: '11999\nlines' },
        ]);
      }
    });
  });

  describe('the zip', () => {
    const text = [HEAD, line('7580000000000000001'), line('7580000000000000002'), ''].join('\n');
    const TOO_LARGE = ['invalid', 'too_large', null];

    it('is read whether its file is packed or stored', () => {
      for (const level of [0, 6] as const) {
        expect(leadsOf(file(zipOf(text, level))).map(({ id }) => id)).toEqual([
          '7580000000000000001',
          '7580000000000000002',
        ]);
      }
    });

    it('is read from the middle of a larger buffer', () => {
      const zip = zipOf(text);
      const buffer = new Uint8Array(zip.length + 20);
      buffer.set(zip, 10);
      expect(leadsOf(file(buffer.subarray(10, 10 + zip.length)))).toHaveLength(2);
    });

    it('is too large with more than one CSV', () => {
      const data = strToU8(text);
      expect(faultOf(read(file(zipSync({ 'a.csv': data, 'b.CSV': data }))))).toEqual(TOO_LARGE);
    });

    it('is an error when its list names fewer files than it holds', () => {
      const first = strToU8(text);
      const second = strToU8([HEAD, line('7580000000000000003'), ''].join('\n'));
      for (const level of [0, 6] as const) {
        const zip = zipSync({ 'a.csv': first, 'b.csv': second }, { level });
        const view = new DataView(zip.buffer);
        const list = view.getUint32(zip.length - 6, true);
        // The number of files stands twice at the end; the list then begins with the file to name.
        view.setUint16(zip.length - 14, 1, true);
        view.setUint16(zip.length - 12, 1, true);
        expect(faultOf(read(file(zip)))).toEqual(UNREADABLE);
        view.setUint32(zip.length - 6, list + 46 + 'a.csv'.length, true);
        expect(faultOf(read(file(zip)))).toEqual(UNREADABLE);
      }
    });

    it('is an error with nothing or something else in it, or cut off', () => {
      const data = strToU8(text);
      const zip = zipOf(text);
      const wrong = [
        zipSync({}),
        zipSync({ 'a.csv': data, 'b.txt': data }),
        zipSync({ 'a/': new Uint8Array(), 'a/b.csv': data }),
        zip.slice(0, -30),
        zip.slice(0, 60),
        bytesOf('PK'),
      ];
      for (const body of wrong) expect(faultOf(read(file(body)))).toEqual(UNREADABLE);
      expect(faultOf(read(file(zipOf('failed to download.'))))).toEqual(lacks('lead id'));
    });

    it('that says it is too large is not unpacked at all', () => {
      const count = countUnpacked();
      const bomb = bombOf(LIMIT + 1);
      expect(faultOf(read(file(bomb)))).toEqual(TOO_LARGE);
      expect(count.bytes).toBe(0);
    });

    it('that lies about its size is stopped below 34 MB', () => {
      const count = countUnpacked();
      const bomb = bombOf(40_000_000);
      expect(bomb.length).toBeLessThan(400_000);
      for (const size of [0, 100, LIMIT]) {
        count.bytes = 0;
        expect(faultOf(read(file(lie(bomb, size))))).toEqual(TOO_LARGE);
        expect(count.bytes).toBeGreaterThan(LIMIT);
        expect(count.bytes).toBeLessThan(34_000_000);
      }
    });

    it('of exactly the limit is unpacked', () => {
      const count = countUnpacked();
      // The last byte is no UTF-8, so that nothing reads 33 million characters as a CSV.
      expect(faultOf(read(file(bombOf(LIMIT, 0xff))))).toEqual(UNREADABLE);
      expect(count.bytes).toBe(LIMIT);
    });

    it('that gives more or less than it says is an error, not a shorter list', () => {
      const size = strToU8(text).length;
      for (const level of [0, 6] as const) {
        for (const stated of [size - 1, size + 1, 0]) {
          expect(faultOf(read(file(lie(zipOf(text, level), stated))))).toEqual(UNREADABLE);
        }
      }
    });
  });

  describe("people's data", () => {
    const MARK = 'marked.person@example.com';
    const COLUMNS = HEAD.split(',').length;
    /** Ways to break a file whose second row has the mark in one of its cells. */
    const BREAKS: Record<string, (rows: string[][]) => Uint8Array | string> = {
      'a cell too many': (rows) => join([...rows, [...(rows[1] as string[]), 'x']]),
      'a cell too few': (rows) => join([...rows, (rows[1] as string[]).slice(1)]),
      'a wrong time': (rows) => join(rows.map((row) => row.map((c, i) => (i === 1 ? `${c}x` : c)))),
      'a wrong id': (rows) => join(rows).replace('7580000000000000001', MARK),
      'no header': (rows) => join(rows.slice(1)),
      'the header last': (rows) => join([...rows.slice(1), rows[0] as string[]]),
      'an open quote': (rows) => `${join(rows)}"${MARK}`,
      'a quote inside a cell': (rows) => join(rows).replaceAll(MARK, `${MARK}"${MARK}"`),
      'a byte that is no UTF-8': (rows) => new Uint8Array([...bytesOf(join(rows)), 0xff]),
      'a brace first': (rows) => `{${join(rows)}`,
      'a zip that is cut off': (rows) => zipOf(join(rows)).slice(0, -8),
      'a zip that lies': (rows) => lie(zipOf(join(rows)), 5),
    };
    const join = (rows: string[][]) => rows.map((row) => row.join(',')).join('\n');

    it.each(Object.keys(BREAKS))('stands in no error of a file with %s', (name) => {
      for (let column = 0; column < COLUMNS; column++) {
        const row = line('7580000000000000001').split(',');
        row[column] = MARK;
        const good = line('7580000000000000002').split(',');
        const body = (BREAKS[name] as (rows: string[][]) => Uint8Array | string)([
          HEAD.split(','),
          row,
          good,
        ]);
        for (const cursor of [LAST, `file:us:${TASK}`]) {
          const answer = read(file(body), cursor);
          expect(answer.ok, `${name}, column ${column}`).toBe(false);
          expect(JSON.stringify(answer)).not.toMatch(/marked|person|example/);
        }
      }
    });

    it('stands in no error of a file with a header of its own', () => {
      const answer = read(file(`${MARK},${HEAD.slice(8)}\n${line('7')}`));
      expect(answer.ok).toBe(false);
      expect(JSON.stringify(answer)).not.toContain(MARK);
    });
  });
}
