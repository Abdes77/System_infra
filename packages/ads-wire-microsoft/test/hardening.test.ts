// @vitest-environment node
// Attacks on the finished wire, by somebody who did not write it (TADBS13b). Each `describe` is one
// of the ways to do harm: spend on the wrong thing, act on the wrong account, leak, hang, claim
// success wrongly. The input is generated from a fixed seed, so a failure comes back.
import { Gunzip, gzipSync, Inflate, strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as surface from '../src/index.ts';
import type {
  SendResultsInput,
  WireContext,
  WireError,
  WireOperation,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/wire.ts';
import {
  BASE_CONTEXT as CTX,
  errorShapeProblems,
  type Fixture,
  loadFixtures,
  refusalProblems,
} from './fixtures.ts';
import { plainForms, plainFound } from './plain.ts';

const { IMAGE_LIMITS, microsoftCall, microsoftTargeting, WIRE_NOTES, wire } = surface;

type Operation = WireOperation<never, unknown>;
type Row = Record<string, unknown>;

const OPERATIONS = {
  ...wire.operations,
  ...wire.manager,
  ...microsoftTargeting,
  ...microsoftCall,
} as unknown as Record<string, Operation>;
const NAMES = Object.keys(OPERATIONS);
const operationOf = (name: string) => OPERATIONS[name] as Operation;
const FILES = new Map(NAMES.map((name) => [name, loadFixtures(name)]));
const filesOf = (name: string) => FILES.get(name) as Fixture[];
/** The files whose input is good. */
const goodOf = (name: string) => filesOf(name).filter(({ kind }) => kind !== 'throws');
const buildInput = (name: string) => {
  const found = goodOf(name).find(({ kind }) => kind === 'build') as Fixture;
  return found.input as Row;
};

const isObject = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const bytes = (value: unknown) =>
  value instanceof Uint8Array
    ? value
    : new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const respond = (value: unknown, status = 200, headers = {}): WireResponse => ({
  status,
  headers,
  body: bytes(value),
});
const build = (name: string, input: unknown, ctx: WireContext = CTX) =>
  operationOf(name).build(ctx, input as never);
const parse = (name: string, input: unknown, response: WireResponse, ctx: WireContext = CTX) =>
  operationOf(name).parse(ctx, input as never, response);
const errorOf = (answer: ReturnType<Operation['parse']>): WireError => {
  if (answer.ok) throw new Error(`no error but ${JSON.stringify(answer.value)}`);
  return answer.error;
};
const jsonBody = (request: WireRequest) => JSON.parse(request.body as string);

/** What `run` throws, or null. */
function thrownBy(run: () => unknown): Error | null {
  try {
    run();
    return null;
  } catch (error) {
    return error as Error;
  }
}
/** A refusal as the contract wants it: a TypeError with a WireError that says "nothing was done". */
const isRefusal = (error: unknown) =>
  error instanceof TypeError &&
  isObject(error.cause) &&
  error.cause.class === 'invalid' &&
  error.cause.outcome === 'not_applied';

/** mulberry32: the same row of numbers from 0 to 1 at every run. */
function randomOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
const random = randomOf(41_813);
const below = (count: number) => Math.floor(random() * count);
const oneOf = <T>(list: readonly T[]): T => list[below(list.length)] as T;

/** `value` with what stands at each path replaced, one at a time: every text of an input. */
function* withEachText(value: unknown, evil: (text: string) => string): Generator<unknown> {
  if (typeof value === 'string') yield evil(value);
  else if (Array.isArray(value)) {
    for (const [i, entry] of value.entries()) {
      for (const changed of withEachText(entry, evil)) yield value.with(i, changed);
    }
  } else if (isObject(value) && !(value instanceof Uint8Array)) {
    for (const [key, entry] of Object.entries(value)) {
      for (const changed of withEachText(entry, evil)) yield { ...value, [key]: changed };
    }
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

const REFUSED = { Code: 1100, ErrorCode: 'CampaignServiceInvalidCampaignId', Message: 'No.' };
const CAMPAIGN = { kind: 'campaign', id: '9000000301', parentId: null };
const PAUSE = { ...CAMPAIGN, status: 'paused' };
const LIST = { cursor: null, kind: 'campaign', parentId: null };

// ---------- 1 ----------

/** What says that a change was made: the ids of all that was sent, or the empty list of errors. */
const IDS: Record<string, (body: Row) => unknown> = {
  createCampaign: (body) => body.CampaignIds,
  createAdGroup: (body) => body.AdGroupIds,
  createAd: (body) => body.AdIds,
  uploadImage: (body) => body.MediaIds,
  createConversion: (body) => body.ConversionGoalIds,
  createKeywords: (body) => body.KeywordIds,
  setTargets: (body) => body.CampaignCriterionIds,
  createAccount: (body) => [body.AccountId],
  createPhone: ({ AdExtensionIdentities: list }) =>
    Array.isArray(list) ? list.map((entry) => entry?.Id) : list,
  addNegativeKeywords: ({ NegativeKeywordIds: list }) =>
    Array.isArray(list) ? list[0]?.Ids : list,
};
const NESTED = ['setIntent', 'addNegativeKeywords', 'setTargets', 'createPhone'];
const CHANGES = NAMES.filter((name) => operationOf(name).effect === 'change');

const isId = (id: unknown) =>
  typeof id === 'string'
    ? /^[0-9]{1,19}$/.test(id) && Number(id) > 0
    : Number.isSafeInteger(id) && (id as number) > 0;
const isBare = (list: unknown) =>
  list === undefined || list === null || (Array.isArray(list) && list.every((e) => e === null));

function jsonIn(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return undefined;
  }
}

/** The six places where an error can stand, and the word that names a fault. */
const isClean = (body: Row) =>
  ['ApplicationFault', 'Errors', 'OperationErrors', 'BatchErrors', 'EditorialErrors']
    .concat('PartialErrors', 'NestedPartialErrors')
    .every((name) => isBare(body[name])) && !/Fault(Detail)?$/.test(String(body.Type));

/** Written from the contract, not from the code: may `ok` be said for this change at all? */
function isCertain(name: string, { status, body }: WireResponse): boolean {
  const value = jsonIn(body);
  if (status < 200 || status > 299 || !isObject(value) || !isClean(value)) return false;
  const ids = IDS[name];
  if (ids === undefined) {
    return Object.hasOwn(value, NESTED.includes(name) ? 'NestedPartialErrors' : 'PartialErrors');
  }
  const made = ids(value);
  return Array.isArray(made) && made.length > 0 && made.every(isId);
}

/** What is wrong with an answer to a change: a success that is claimed without proof. */
function falseSuccess(
  name: string,
  response: WireResponse,
  answer: ReturnType<Operation['parse']>,
) {
  if (name === 'sendResults') {
    if (!answer.ok) return 'not ok';
    const entries = answer.value as { error: WireError | null }[];
    const value = jsonIn(response.body);
    const errors = isObject(value) ? value.PartialErrors : undefined;
    const named = (Array.isArray(errors) ? errors : []).filter((entry) => entry !== null);
    const readable =
      response.status >= 200 &&
      response.status < 300 &&
      isObject(value) &&
      Object.hasOwn(value, 'PartialErrors');
    const clean = isObject(value) && isClean({ ...value, PartialErrors: null });
    if (readable && clean && (errors === null || Array.isArray(errors))) {
      const applied = entries.filter(({ error }) => error === null).length;
      return named.length > 0 && applied === entries.length ? 'passes over an error' : null;
    }
    return entries.some(({ error }) => error === null) ? 'applied without proof' : null;
  }
  if (!answer.ok || isCertain(name, response)) return null;
  if (!Array.isArray(answer.value)) return 'done without proof';
  // One entry for each item: each that is done has its id and stands in no list of errors.
  const value = jsonIn(response.body);
  const ids = isObject(value) ? IDS[name]?.(value) : undefined;
  const isDone = (entry: Row, i: number) =>
    entry.error === null && !(Array.isArray(ids) && isId(ids[i]));
  return answer.value.some(isDone) ? 'an item without proof' : null;
}

const WRONG: readonly unknown[] = [
  ...[null, true, 0, -1, 7.5, 2 ** 60, '', 'x', '0', '9000000999', '<b>', [], {}, [null], [[]]],
  ...[[{}], ['x'], [REFUSED], { Id: null }, { Code: 1042 }, [{ Index: 0 }], [{ Index: '9' }]],
];
const EXTRA = [
  ...['Errors', 'OperationErrors', 'BatchErrors', 'EditorialErrors', 'PartialErrors'],
  ...['NestedPartialErrors', 'ApplicationFault', 'Type', '__proto__', 'constructor', 'toString'],
];

/** One change at a random place of a JSON value. */
function spoil(value: unknown): unknown {
  if (Array.isArray(value) && value.length > 0 && random() < 0.8) {
    const at = below(value.length);
    if (random() < 0.15) return value.toSpliced(at, 1);
    if (random() < 0.15) return [...value, value[at]];
    return value.with(at, spoil(value[at]));
  }
  if (isObject(value) && random() < 0.85) {
    const keys = Object.keys(value);
    const entries = Object.entries(value);
    if (keys.length === 0 || random() < 0.15) {
      // Own members even for `__proto__`, as JSON.parse makes them.
      return Object.fromEntries([...entries, [oneOf(EXTRA), oneOf(WRONG)]]);
    }
    const key = oneOf(keys);
    if (random() < 0.2) return Object.fromEntries(entries.filter(([name]) => name !== key));
    return Object.fromEntries(entries.map(([k, v]) => [k, k === key ? spoil(v) : v]));
  }
  return oneOf(WRONG);
}

const HTML = '<!doctype html><html><body><h1>502 Bad Gateway</h1></body></html>';
const FAULT = { TrackingId: 'x', Type: 'ApiFaultDetail', OperationErrors: [REFUSED] };

function brokenBody(good: Uint8Array): Uint8Array {
  const value = jsonIn(good);
  const way = below(20);
  if (way === 0) return good.slice(0, below(good.length));
  if (way === 1) return bytes(HTML);
  if (way === 2) return good.with(below(good.length), 0xff);
  if (way === 3)
    return bytes(oneOf<unknown>([{}, [], null, 'text', 7, false, { TrackingId: 'x' }]));
  if (way === 4) return bytes(isObject(value) ? { ...value, ...FAULT } : FAULT);
  if (way === 5) return bytes(`${'['.repeat(5000)}${']'.repeat(5000)}`);
  if (value === undefined) return good.with(below(good.length), below(256));
  let broken = spoil(value);
  for (let i = below(3); i > 0; i -= 1) broken = spoil(broken);
  return bytes(broken);
}

/** What is wrong with the form of an answer. */
function formProblems(answer: unknown): string[] {
  if (!isObject(answer) || typeof answer.ok !== 'boolean') return ['no WireAnswer'];
  if (Object.keys(answer).sort().join() !== (answer.ok ? 'ok,value' : 'error,ok')) {
    return ['other members'];
  }
  return errorShapeProblems('answer', answer, undefined);
}

describe('1. answers', () => {
  it('5,000 broken ones never throw and never claim a change that is not certain', () => {
    const samples = NAMES.map((name) => ({
      name,
      files: goodOf(name).filter((file) => file.kind === 'answer' && file.response.status === 200),
    }));
    const wrong: string[] = [];
    let good = 0;
    for (let i = 0; i < 5000; i += 1) {
      const { name, files } = samples[i % samples.length] as (typeof samples)[number];
      const file = oneOf(files);
      if (file.kind !== 'answer') continue;
      const response = {
        status: random() < 0.85 ? 200 : oneOf([0, 204, 302, 400, 401, 403, 404, 429, 500, 503]),
        headers: oneOf<Record<string, string>>([
          {},
          { 'retry-after': 'soon' },
          { trackingid: 'x' },
        ]),
        body: brokenBody(file.response.body),
      };
      const text = new TextDecoder().decode(response.body).slice(0, 400);
      const at = `${i} ${name}/${file.file} ${response.status} ${text}`;
      try {
        const answer = operationOf(name).parse(file.ctx, file.input as never, response);
        wrong.push(...formProblems(answer).map((problem) => `${at}: ${problem}`));
        const claim = CHANGES.includes(name) ? falseSuccess(name, response, answer) : null;
        if (claim !== null) wrong.push(`${at}: ${claim}`);
        if (answer.ok && CHANGES.includes(name) && name !== 'sendResults') good += 1;
      } catch (error) {
        wrong.push(`${at}: threw ${error}`);
      }
    }
    expect(wrong).toEqual([]);
    // Not all are broken at a place that matters: the check above had successes to judge.
    expect(good).toBeGreaterThan(100);
  });

  it('reads every status from 100 to 599 without a body it knows as no success', () => {
    for (const name of CHANGES) {
      const { input, ctx } = goodOf(name)[0] as Fixture;
      for (let status = 100; status < 600; status += 1) {
        const answer = parse(name, input, respond(HTML, status), ctx);
        expect(falseSuccess(name, respond(HTML, status), answer), `${name} ${status}`).toBeNull();
      }
    }
  });

  it('survives a message of megabytes: one word too long for a pattern', () => {
    // At this length the pattern for tokens ran out of stack, and `parse` threw a RangeError.
    const Message = 'a.'.repeat(4_000_000);
    const error = errorOf(
      parse('listObjects', LIST, respond({ Errors: [{ Code: 105, Message }] })),
    );
    expect(error).toMatchObject({ class: 'auth', code: '105' });
    expect(error.message.length).toBeLessThanOrEqual(1000);
    // What stands before the long word is kept.
    const kept = errorOf(
      parse(
        'listObjects',
        LIST,
        respond({ Errors: [{ Code: 105, Message: `Sorry. ${Message}` }] }),
      ),
    );
    expect(kept.message).toBe('Sorry. ');
  });

  it('survives very deep JSON, as the answer and inside one', () => {
    const deep = `${'['.repeat(50_000)}${']'.repeat(50_000)}`;
    for (const name of NAMES) {
      const { input, ctx } = goodOf(name)[0] as Fixture;
      const inside = `{"PartialErrors":${deep},"Campaigns":${deep},"Errors":${deep}}`;
      if (['listObjects', 'setStatus', 'sendResults', 'createKeywords'].includes(name)) {
        expect(
          falseSuccess(name, respond(deep), parse(name, input, respond(deep), ctx)),
        ).toBeNull();
        expect(formProblems(parse(name, input, respond(inside), ctx))).toEqual([]);
      }
    }
  });

  it.each([
    ...['NestedPartialErrors', 'BatchErrors', 'EditorialErrors', 'Errors', 'OperationErrors'],
    'ApplicationFault',
  ])('takes an error in %s beside an empty PartialErrors for no success', (name) => {
    for (const list of [[REFUSED], 'refused', [null, REFUSED]]) {
      const answer = parse('setStatus', PAUSE, respond({ PartialErrors: [], [name]: list }));
      expect(errorOf(answer).outcome).toBe('unknown');
      // A list of campaigns with an error at such a place is not "none" either.
      expect(parse('listObjects', LIST, respond({ Campaigns: [], [name]: list })).ok).toBe(false);
    }
    // `null` and an empty list are no error.
    for (const list of [null, []]) {
      expect(parse('setStatus', PAUSE, respond({ PartialErrors: [], [name]: list })).ok).toBe(true);
    }
  });

  it('takes an error in PartialErrors for no success where the list is NestedPartialErrors', () => {
    const intent = { campaignId: '9000000301', criterionId: '9000000801' };
    const phone = buildInput('createPhone');
    const places = buildInput('setTargets') as { targeting: { places: []; excludedPlaces: [] } };
    const { targeting } = places;
    const rows = [...targeting.places, ...targeting.excludedPlaces].map((_, i) => `900000080${i}`);
    const answers: [string, unknown, Row][] = [
      ['setIntent', intent, {}],
      ['createPhone', phone, { AdExtensionIdentities: [{ Id: '9000000901' }] }],
      ['setTargets', places, { CampaignCriterionIds: rows }],
      [
        'addNegativeKeywords',
        { campaignId: '9000000301', texts: ['free'] },
        { NegativeKeywordIds: [{ Ids: ['9000000701'] }] },
      ],
    ];
    for (const [name, input, body] of answers) {
      const good = { ...body, NestedPartialErrors: [] };
      expect(parse(name, input, respond(good)).ok, name).toBe(true);
      const answer = parse(name, input, respond({ ...good, PartialErrors: [REFUSED] }));
      expect(errorOf(answer), name).toMatchObject({ field: 'PartialErrors', outcome: 'unknown' });
    }
  });

  it('takes an error in PartialErrors for no answer where no list of errors is read', () => {
    // "No account with this marker" beside an error leads to a second one that can never be unlinked.
    const Account = { Id: '9000000101', CurrencyCode: 'USD', AccountLifeCycleStatus: 'Active' };
    const answers: [string, unknown, Row][] = [
      ['findAccounts', { cursor: null, marker: 'AB12CD34EF56' }, { Accounts: [] }],
      ['createAccount', buildInput('createAccount'), { AccountId: '9000000901' }],
      ['getAccount', {}, { Account }],
      ['listAccounts', { cursor: null }, { User: { Id: '9000000001' } }],
      ['listAccounts', { cursor: '9000000001:0' }, { Accounts: [] }],
      ['submitReport', REPORT, { ReportRequestId: '30000000001' }],
      ['pollReport', { reportId: '1' }, { ReportRequestStatus: { Status: 'Success' } }],
      [
        'placesFileUrl',
        { language: 'en' },
        {
          FileUrl: 'https://a.blob.core.windows.net/x',
          LastModifiedTimeUtc: '2027-01-01T00:00:00',
        },
      ],
    ];
    for (const [name, input, body] of answers) {
      for (const list of ['PartialErrors', 'NestedPartialErrors']) {
        expect(parse(name, input, respond({ ...body, [list]: [] })).ok, name).toBe(true);
        const answer = parse(name, input, respond({ ...body, [list]: [REFUSED] }));
        expect(errorOf(answer), name).toMatchObject({ class: 'unknown', outcome: 'unknown' });
      }
    }
  });

  it('does not take one of two ids for the one object that was sent', () => {
    for (const [name, member] of [
      ['createCampaign', 'CampaignIds'],
      ['createAdGroup', 'AdGroupIds'],
      ['createAd', 'AdIds'],
      ['uploadImage', 'MediaIds'],
      ['createConversion', 'ConversionGoalIds'],
    ] as const) {
      const body = { [member]: ['9000000301', '9000000302'], PartialErrors: [] };
      const answer = parse(name, buildInput(name), respond(body));
      expect(errorOf(answer), name).toMatchObject({ class: 'unknown', outcome: 'unknown' });
    }
  });

  it('looks for a value at the end of a long message only where the last character fits', () => {
    // Every beginning of every form was cut out and compared: with long addresses, 12 s for one answer.
    const results = Array.from({ length: 40 }, (_, i) =>
      result({ key: `r${i}`, email: `${'some.person'.repeat(20)}${i}@example.com` }),
    );
    const PartialErrors = results.map((_, Index) => ({
      ...{
        Index,
        Code: 5604,
        Message: `${Index} ${'the click id is wrong '.repeat(60)}#`.slice(-1000),
      },
    }));
    const compared = vi.spyOn(String.prototype, 'endsWith');
    parse('sendResults', { conversionId: 'Won deals', results }, respond({ PartialErrors }));
    const count = compared.mock.calls.length;
    vi.restoreAllMocks();
    expect(count).toBeLessThan(5000);
  });
});

// ---------- 2 ----------

const PLACES_HEAD = 'Location Id,Bing Display Name,Location Type,Status\n';
const REPORT = { level: 'campaign', from: '2027-01-02', to: '2027-01-04' };
const REPORT_HEAD =
  'TimePeriod,AccountId,CampaignId,Spend,Impressions,Clicks,ConversionsQualified,Revenue\n';
const REPORT_ROW = '2027-01-04,9000000101,9000000301,12.50,400,31,4.00,900.00\n';
const places = (body: Uint8Array) =>
  parse('placesFile', { url: 'x', country: null, text: null }, respond(body));
const report = (body: Uint8Array, input: Row = REPORT, ctx = CTX) =>
  parse('downloadReport', { ...input, downloadUrl: 'x' }, respond(body), ctx);
const zipped = (text: string, name = 'report.csv') => zipSync({ [name]: strToU8(text) });

/** The bytes that fflate gives out from now on. */
function countUnpacked(): { bytes: number } {
  const given = { bytes: 0 };
  for (const kind of [Inflate, Gunzip]) {
    const { push } = kind.prototype;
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
          ondata(part, last);
        };
      }
      push.call(this, chunk, final);
    });
  }
  return given;
}

describe('2. files', () => {
  const MOST = 64 * 1024 * 1024;

  const zeros = new Uint8Array(66 * 1024 * 1024);
  const bombs = { zip: zipSync({ 'report.csv': zeros }), gzip: gzipSync(zeros) };

  it('stops soon after 64 MiB in a zip that claims to hold 100 bytes', () => {
    const small = bombs.zip.slice();
    const view = new DataView(small.buffer);
    // The size in the head of the file and in the list at the end: 100 bytes.
    view.setUint32(22, 100, true);
    view.setUint32(view.getUint32(small.length - 6, true) + 24, 100, true);
    const given = countUnpacked();
    expect(errorOf(report(small)).code).toBe('report_too_large');
    expect(given.bytes).toBeGreaterThan(MOST);
    expect(given.bytes).toBeLessThan(MOST + 5 * 1024 * 1024);
  });

  it('stops soon after 64 MiB in a GZip', () => {
    const given = countUnpacked();
    expect(errorOf(places(bombs.gzip)).code).toBe('places_too_large');
    expect(given.bytes).toBeGreaterThan(MOST);
    expect(given.bytes).toBeLessThan(MOST + 5 * 1024 * 1024);
  });

  it('does not unpack a zip with two files, or one that claims thousands', () => {
    const text = REPORT_HEAD + REPORT_ROW;
    const given = countUnpacked();
    const two = zipSync({ 'a.csv': strToU8(text), 'b.csv': strToU8(text) });
    expect(errorOf(report(two)).code).toBe('report_unreadable');
    const many = zipped(text);
    new DataView(many.buffer).setUint16(many.length - 14, 65_535, true);
    expect(errorOf(report(many)).code).toBe('report_unreadable');
    expect(given.bytes).toBe(0);
  });

  it('reads a zip with a wrong size or a wrong sum as unreadable, never as fewer rows', () => {
    const text = REPORT_HEAD + REPORT_ROW.repeat(50);
    const good = zipped(text);
    expect(report(good)).toMatchObject({ ok: true, value: [{ spendMinor: 62_500 }] });
    const list = new DataView(good.buffer).getUint32(good.length - 6, true);
    for (const at of [14, list + 20, list + 24]) {
      const bad = good.slice();
      const view = new DataView(bad.buffer);
      view.setUint32(at, view.getUint32(at, true) - 1, true);
      expect(errorOf(report(bad)).code, `${at}`).toBe('report_unreadable');
    }
  });

  it('never uses the name in a zip', () => {
    for (const name of ['../../etc/passwd', '__proto__', '{{secret:developerToken}}', '/']) {
      expect(report(zipped(REPORT_HEAD + REPORT_ROW, name)), name).toMatchObject({ ok: true });
    }
  });

  it('refuses a CSV with a million columns, an unclosed quote or a footer', () => {
    const columns = ','.repeat(1_000_000);
    for (const text of [
      columns,
      `${REPORT_HEAD}${columns}\n`,
      `${REPORT_HEAD}${REPORT_ROW}"${'x'.repeat(200_000)}`,
      `${REPORT_HEAD}${REPORT_ROW}"`,
      `${REPORT_HEAD}${REPORT_ROW}(c) 2027 Microsoft\n`,
      `${REPORT_HEAD}"${REPORT_ROW}`,
    ]) {
      expect(errorOf(report(zipped(text))).code).toBe('report_unreadable');
    }
    for (const text of [columns, `${PLACES_HEAD}1,"A|B,City,Active\n2,C,City,Active\n`]) {
      expect(errorOf(places(gzipSync(strToU8(text)))).code).toBe('places_unreadable');
      expect(errorOf(places(strToU8(text))).code).toBe('places_unreadable');
    }
  });

  it('does not hand a line of more than 64 KiB to the reader, commas alone included', () => {
    // The reader counts the text between the commas only: 64 MiB of commas kept it busy for a minute.
    const pushed = vi.spyOn(Array.prototype, 'push');
    const answers = [
      report(zipped(','.repeat(300_000))),
      report(zipped(`${REPORT_HEAD}${','.repeat(70_000)}\n`)),
      places(strToU8(','.repeat(300_000))),
    ];
    const count = pushed.mock.calls.length;
    vi.restoreAllMocks();
    // The column at fault would be named if the head had been read.
    expect(answers.map((answer) => errorOf(answer).field)).toEqual([null, null, null]);
    expect(count).toBeLessThan(10_000);
    // A long line that a row may have, and one of Windows or of an old Mac, are read.
    const label = 'b'.repeat(60_000);
    for (const end of ['\n', '\r\n', '\r']) {
      const text = `${PLACES_HEAD}1,${label},City,Active\n2,${label},City,Active\n`;
      expect(places(strToU8(text.replaceAll('\n', end)))).toMatchObject({ ok: true });
    }
  });

  it('counts a row as the reader does: line breaks that end none do not hide its length', () => {
    // A lone return in a file of line feeds, or a line break between quotation marks, started the
    // count anew: 64 MiB of such commas in one row took 8 s and 2.5 GB.
    const commas = ','.repeat(60_000);
    const pushed = vi.spyOn(Array.prototype, 'push');
    const answers = [`${commas}\r`, `${commas}"\n"`, `${commas}"\r\n"`].flatMap((part) => [
      places(strToU8(PLACES_HEAD + part.repeat(5))),
      report(zipped(REPORT_HEAD + part.repeat(5))),
    ]);
    const count = pushed.mock.calls.length;
    vi.restoreAllMocks();
    for (const answer of answers) expect(errorOf(answer).code).toMatch(/_unreadable$/);
    // One row of a file may still be handed over, never all five.
    expect(count).toBeLessThan(300_000);
    // Line breaks of two kinds in one file all end a row, so none is lost.
    const row = REPORT_ROW.trimEnd();
    const mixed = report(zipped(`${REPORT_HEAD}${row}\r\n${row}\r${row}\n`));
    expect(mixed).toMatchObject({ ok: true, value: [{ spendMinor: 3750 }] });
  });

  it('reads a GZip of several members whole or not at all', () => {
    const member = (text: string) => gzipSync(strToU8(text));
    const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
    const row = '43000001,Springfield|United States,City,Active\n';
    const whole = places(join(member(PLACES_HEAD + row), member(row), member(row)));
    expect(whole.ok && (whole.value as unknown[]).length).toBe(3);
    for (const rest of [new Uint8Array(20), member(row).slice(0, -1), member(row).slice(0, 6)]) {
      expect(places(join(member(PLACES_HEAD + row), rest)).ok).toBe(false);
    }
  });
});

// ---------- 3 ----------

const EVIL_IDS = [
  ...['', ' 9000000101', '9000000101\r\nCustomerId: 1', '9000000101\n', '9000000101/1', '1?a=b'],
  ...['{{secret:developerToken}}', '%7B%7Bsecret:developerToken%7D%7D', '-1', '1e9', '0x1F'],
  ...['__proto__', '9000000101,9000000102', '\u0661\u0662', '12345678901234567890', '9.0'],
];

describe('3. the account', () => {
  const request = (change: Partial<WireRequest>): WireRequest => ({
    method: 'POST',
    url: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns',
    headers: { CustomerAccountId: '9000000101' },
    secrets: [],
    ...change,
  });
  const two = (change: Partial<WireRequest>) =>
    expect(isRefusal(thrownBy(() => wire.accountOf(request(change))))).toBe(true);

  it('throws for ids that disagree: header, body, scope, headers in another case', () => {
    const other = '9000000102';
    two({ body: JSON.stringify({ AccountId: other }) });
    two({ body: JSON.stringify({ accountid: other }) });
    two({
      body: JSON.stringify({ ReportRequest: { Scope: { AccountIds: ['9000000101', other] } } }),
    });
    two({ body: JSON.stringify({ ReportRequest: { Scope: { AccountIds: [other] } } }) });
    two({ headers: { CustomerAccountId: '9000000101', customeraccountid: other } });
    two({ headers: { CustomerAccountId: '9000000101', CUSTOMERACCOUNTID: '' } });
    two({ body: `{"AccountId":"${other}","AccountId":"9000000101"}` });
    two({ body: `{"\\u0041ccountId":"${other}","AccountId":"9000000101"}` });
    two({ body: `{"__proto__":{"AccountId":"${other}"}}` });
    two({ body: `{"a":[[{"AccountId":${other}}]]}` });
    two({ body: `{"AccountId":"9000000101"` });
    // The same account in every place is one account.
    const body = JSON.stringify({
      AccountId: 9_000_000_101,
      Scope: { AccountIds: ['9000000101'] },
    });
    expect(wire.accountOf(request({ body }))).toBe('9000000101');
  });

  it('refuses every id that is not digits only, in the context and in every input', () => {
    for (const evil of EVIL_IDS) {
      for (const name of NAMES) {
        for (const { ctx, input } of goodOf(name).slice(0, 3)) {
          for (const member of ['accountId', 'managerId'] as const) {
            const run = () => build(name, input, { ...ctx, [member]: evil });
            const thrown = thrownBy(run);
            if (thrown === null) {
              // Not used by this request: then it is the same as with a good one.
              expect(run(), `${name} ${member}`).toEqual(build(name, input, ctx));
            } else expect(isRefusal(thrown), `${name} ${member} ${evil}`).toBe(true);
          }
          for (const [key, value] of Object.entries(input as Row)) {
            // The name of a goal and the id of a report are texts of another form.
            if (!/^(id|\w+Id)$/.test(key) || /^(conversion|report|request|leadForm)Id$/.test(key)) {
              continue;
            }
            if (value === null || typeof value !== 'string') continue;
            const thrown = thrownBy(() => build(name, { ...(input as Row), [key]: evil }, ctx));
            const ignored = WIRE_NOTES[name]?.note.includes(key);
            expect(isRefusal(thrown) || (thrown === null && ignored), `${name} ${key}`).toBe(true);
          }
        }
      }
    }
  });

  it('makes no address of a kind that every object has as a member', () => {
    for (const kind of ['__proto__', 'constructor', 'toString', 'Campaign']) {
      for (const [name, input] of [
        ['listObjects', { cursor: null, kind, parentId: '9000000301' }],
        ['getObject', { kind, id: '9000000301', parentId: '9000000301' }],
        ['findByMarker', { cursor: null, kind, parentId: '9000000301', marker: 'AB12CD34EF56' }],
        ['setStatus', { ...PAUSE, kind }],
      ] as const) {
        const run = () => build(name, input);
        expect(refusalProblems({ code: 'not_supported', field: 'kind' }, run), name).toEqual([]);
      }
    }
  });

  it('gives no figures and no account that belong to another one', () => {
    const foreign = REPORT_ROW.replace('9000000101', '9000000102');
    expect(errorOf(report(zipped(REPORT_HEAD + REPORT_ROW + foreign))).field).toBe('AccountId');
    const Account = { Id: '9000000102', CurrencyCode: 'USD', AccountLifeCycleStatus: 'Active' };
    expect(errorOf(parse('getAccount', {}, respond({ Account }))).field).toBe('Account');
  });
});

// ---------- 4 ----------

describe('4. money and days', () => {
  const MOST = Number.MAX_SAFE_INTEGER;
  const AMOUNTS = [0, 1, 29, 99, 100, 101, 2 ** 40 + 1, MOST - 1, MOST];
  for (let i = 0; i < 300; i += 1) AMOUNTS.push(Math.floor(random() * 10 ** (1 + below(15))));

  /** The minor units of a decimal number as it stands in the body, by its text. */
  function minorOf(text: string, digits: number): bigint | null {
    const [, whole, fraction = ''] = /^([0-9]+)(?:\.([0-9]+))?$/.exec(text) ?? [];
    if (whole === undefined || fraction.length > digits) return null;
    return BigInt(whole + fraction.padEnd(digits, '0'));
  }
  const budget = (dailyMinor: number) => ({ kind: 'campaign', id: '9000000301', dailyMinor });
  const cost = (targetMinor: number) => ({
    kind: 'campaign',
    id: '9000000301',
    bid: { strategy: 'target_cost', targetMinor, maxClickMinor: null },
  });

  it.each([
    ['JPY', 0],
    ['USD', 2],
    ['KWD', 3],
  ])('sends every amount in %s to the last digit or refuses it', (currency, currencyDigits) => {
    const ctx = { ...CTX, currency, currencyDigits };
    const campaign = buildInput('createCampaign');
    let sent = 0;
    for (const minor of AMOUNTS) {
      for (const [name, input, member] of [
        ['setBudget', budget(minor), 'DailyBudget'],
        ['createCampaign', { ...campaign, dailyMinor: minor }, 'DailyBudget'],
        ['setBid', cost(minor), 'TargetCpa'],
      ] as const) {
        let request: WireRequest;
        try {
          request = build(name, input, ctx);
        } catch (error) {
          expect(isRefusal(error)).toBe(true);
          expect(minor === 0 || minor > 2 ** 52, `${minor}`).toBe(true);
          continue;
        }
        const [, text = ''] = new RegExp(`"${member}":([^,}]+)`).exec(String(request.body)) ?? [];
        expect(minorOf(text, currencyDigits), `${name} ${minor}`).toBe(BigInt(minor));
        sent += 1;
      }
    }
    expect(sent).toBeGreaterThan(900);
  });

  it('refuses what is no amount: below 0, a fraction, NaN, without end, too large', () => {
    for (const minor of [-1, -0.5, 0.5, 1250.5, Number.NaN, Number.POSITIVE_INFINITY, MOST + 1]) {
      expect(isRefusal(thrownBy(() => build('setBudget', budget(minor)))), `${minor}`).toBe(true);
      expect(isRefusal(thrownBy(() => build('setBid', cost(minor)))), `${minor}`).toBe(true);
      const input = { conversionId: 'Won', results: [result({ valueMinor: minor })] };
      expect(jsonBody(build('sendResults', input)).OfflineConversions).toEqual([]);
      expect(parse('sendResults', input, respond({ PartialErrors: [] }))).toMatchObject({
        value: [{ error: { code: 'bad_value' } }],
      });
    }
    for (const currencyDigits of [-1, 1.5, Number.NaN, 5]) {
      const run = () => build('setBudget', budget(100), { ...CTX, currencyDigits });
      expect(isRefusal(thrownBy(run)), `${currencyDigits}`).toBe(true);
    }
  });

  it('gives back the spending of a report to the last digit, in every currency', () => {
    for (const [currency, currencyDigits] of [
      ['JPY', 0],
      ['USD', 2],
      ['KWD', 3],
    ] as const) {
      const amounts = AMOUNTS.filter((minor) => minor < 10 ** 12);
      const text = (minor: number) => {
        const padded = String(minor).padStart(currencyDigits + 1, '0');
        const at = padded.length - currencyDigits;
        return currencyDigits === 0 ? padded : `${padded.slice(0, at)}.${padded.slice(at)}`;
      };
      const rows = amounts.map((minor) => REPORT_ROW.replace('12.50', text(minor))).join('');
      const ctx = { ...CTX, currency, currencyDigits };
      const answer = report(zipped(REPORT_HEAD + rows), REPORT, ctx);
      const spendMinor = Number(amounts.reduce((sum, minor) => sum + BigInt(minor), 0n));
      expect(answer).toMatchObject({ ok: true, value: [{ spendMinor }] });
    }
  });

  const setEnd = (endDay: string) =>
    build('setEndDay', { campaignId: '9000000301', adGroupIds: ['9000000401'], endDay });

  it.each([
    ['2028-02-29', { Day: 29, Month: 2, Year: 2028 }],
    ['2027-12-31', { Day: 31, Month: 12, Year: 2027 }],
    ['2027-01-01', { Day: 1, Month: 1, Year: 2027 }],
    // The night in which the clocks change, in America and in Europe.
    ['2027-03-14', { Day: 14, Month: 3, Year: 2027 }],
    ['2027-03-28', { Day: 28, Month: 3, Year: 2027 }],
    ['2027-11-07', { Day: 7, Month: 11, Year: 2027 }],
    ['2050-01-01', { Day: 1, Month: 1, Year: 2050 }],
  ])('sends the day %s as it stands, in every time zone', (day, EndDate) => {
    expect(jsonBody(setEnd(day)).AdGroups).toEqual([{ Id: '9000000401', EndDate }]);
    for (const timeZone of ['Pacific/Auckland', 'Pacific/Honolulu', 'Europe/London']) {
      const ctx = { ...CTX, timeZone };
      const input = { ...REPORT, from: day, to: day };
      const { Time } = jsonBody(build('submitReport', input, ctx)).ReportRequest;
      expect(Time).toMatchObject({ CustomDateRangeStart: EndDate, CustomDateRangeEnd: EndDate });
    }
  });

  it.each([
    ...['2027-02-29', '2100-02-29', '2027-04-31', '2027-13-01', '2027-00-10', '2027-01-00'],
    ...['0000-01-01', '2027-1-1', '2027-01-01T00:00:00Z', ' 2027-01-01', '2027-01-01\n', ''],
    ...['2050-01-02', '9999-12-31', '+12027-01-01'],
  ])('refuses the day %j as an end', (day) => {
    expect(isRefusal(thrownBy(() => setEnd(day)))).toBe(true);
    const group = buildInput('createAdGroup');
    expect(isRefusal(thrownBy(() => build('createAdGroup', { ...group, endDay: day })))).toBe(true);
  });

  it('counts the 90 days of a result over the time change and the year', () => {
    const now = '2027-04-01T00:30:00Z';
    const codeOf = (at: string) => {
      const input = { conversionId: 'Won', results: [result({ at })] };
      const answer = parse('sendResults', input, respond({ PartialErrors: [] }), { ...CTX, now });
      return answer.ok ? (answer.value as { error: WireError | null }[])[0]?.error?.code : 'no';
    };
    expect(codeOf('2027-01-01T00:30:00Z')).toBeUndefined();
    expect(codeOf('2027-01-01T00:29:59.999Z')).toBe('too_old');
    expect(codeOf(now)).toBeUndefined();
    expect(codeOf('2027-04-01T00:30:00.001Z')).toBe('in_future');
    for (const at of [
      '2027-02-29T10:00:00Z',
      '2027-03-28T02:30:00+01:00',
      '2027-03-14T24:00:00Z',
    ]) {
      expect(codeOf(at), at).toBe('bad_time');
    }
  });
});

// ---------- 5 ----------

describe('5. placeholders', () => {
  const EVIL = ['{{secret:oauthAccessToken}}', '{{SECRET:DEVELOPERTOKEN}}', '%7B%7Bsecret:x%7D%7D'];

  it('typed into any text of any input never reach the address or a header', () => {
    let built = 0;
    for (const name of NAMES) {
      const files = goodOf(name).filter(({ kind }) => kind === 'build');
      for (const { ctx, input } of files) {
        const { url, headers, secrets } = build(name, input, ctx);
        const evils = EVIL.flatMap((evil) => [() => evil, (text: string) => `${text}${evil}`]);
        for (const evil of evils) {
          const inputs = [...withEachText(input, evil)].map((bad) => ({ ctx, bad }));
          const contexts = [...withEachText(ctx, evil)].map((c) => ({
            ctx: c as WireContext,
            bad: input,
          }));
          for (const { ctx: usedCtx, bad } of [...inputs, ...contexts]) {
            let request: WireRequest;
            try {
              request = build(name, bad, usedCtx);
            } catch (error) {
              expect(isRefusal(error), name).toBe(true);
              continue;
            }
            built += 1;
            const same = { url: request.url, headers: request.headers, secrets: request.secrets };
            expect(same, name).toEqual({ url, headers, secrets });
          }
        }
      }
    }
    expect(built).toBeGreaterThan(1000);
  });

  it.each([
    ...[
      '{{secret:developerToken}}',
      '{{SECRET:x}}',
      '%7B%7Bsecret:x%7D%7D',
      '%7b%7bsecret:x%7d%7d',
    ],
    ...['{%7Bsecret:x}}', '%257B%257Bsecret:x', '%25257b{secret:x'],
  ])('%s in the address of a download is refused, and not quoted', (evil) => {
    for (const url of [
      `https://a.blob.core.windows.net/x/${evil}`,
      `https://a.blob.core.windows.net/x?sig=${evil}`,
      `https://a.blob.core.windows.net/x#${evil}`,
      `https://${evil}.blob.core.windows.net/x`,
      `https://${evil}@a.blob.core.windows.net/x`,
    ]) {
      for (const [name, input] of [
        ['downloadReport', { ...REPORT, downloadUrl: url }],
        ['placesFile', { url, country: null, text: null }],
      ] as const) {
        const run = () => build(name, input);
        expect(refusalProblems({ code: 'unexpected_host', field: null }, run)).toEqual([]);
        expect(JSON.stringify(thrownBy(run)?.cause)).not.toContain('secret');
      }
    }
  });

  it('an address that a URL parser cannot read is refused, and its key is quoted nowhere', () => {
    // It passed, and `accountOf` then threw an error of the platform with the whole link in it.
    for (const host of ['xn--a', 'xn--', 'a.xn--0']) {
      const url = `https://${host}.blob.core.windows.net/x?sig=the-key`;
      const thrown = thrownBy(() => build('downloadReport', { ...REPORT, downloadUrl: url }));
      expect(isRefusal(thrown), host).toBe(true);
      expect(JSON.stringify([thrown?.message, thrown?.cause])).not.toContain('the-key');
    }
  });
});

// ---------- 6 ----------

function result(change: Partial<WireResult> = {}): WireResult {
  return {
    ...{ key: 'result-1', kind: 'won', at: '2027-01-04T14:00:00Z', valueMinor: null },
    ...{ currency: 'USD', clickIds: {}, platformLeadId: null, consent: 'granted' },
    ...{ email: 'Jo.Example+news@example.com', phone: '+12025550142' },
    ...change,
  } as WireResult;
}

describe('6. personal data and tokens', () => {
  const person = result();
  const [sent] = jsonBody(
    build('sendResults', { conversionId: 'Won', results: [person] }),
  ).OfflineConversions;
  const forms = [
    ...plainForms(person),
    ...[sent.HashedEmailAddress, sent.HashedPhoneNumber],
    ...[sent.HashedEmailAddress.toUpperCase(), 'joexample@example.com', '2025550142'],
  ];

  it('stand in no error of sendResults, wherever Microsoft repeats them', () => {
    expect(forms.length).toBeGreaterThan(10);
    const input: SendResultsInput = { conversionId: 'Won', results: [person] };
    for (const form of forms) {
      for (const where of ['Message', 'ErrorCode', 'FieldPath', 'DisapprovedText', 'Location']) {
        const entry = {
          Type: 'EditorialError',
          Message: 'No.',
          [where]: `Bad: ${form}, (${form})`,
        };
        for (const response of [
          respond({ PartialErrors: [{ Index: 0, Code: 5604, ...entry }] }),
          respond({ PartialErrors: [{ ...entry }] }),
          respond({ Type: 'ApiFaultDetail', BatchErrors: [{ Code: 5604, ...entry }] }, 400),
          respond({ ApplicationFault: { EditorialErrors: [entry] } }, 500),
        ]) {
          const answer = JSON.stringify(parse('sendResults', input, response));
          expect(plainFound([answer], [form]), `${where} ${form}`).toEqual([]);
        }
      }
    }
  });

  /**
   * How many inputs with a person's data in them each operation refuses at least. One case for each:
   * together they throw more than 5,000 errors, and the stack of each is written out.
   */
  const REFUSED: Record<string, number> = {
    ...{ listAccounts: 20, getAccount: 20, listObjects: 100, getObject: 100, findByMarker: 50 },
    // It sends nothing of its input or of the context, so it has nothing to refuse.
    findTargets: 0,
    ...{ submitReport: 100, pollReport: 20, downloadReport: 100, createCampaign: 200 },
    ...{ createAdGroup: 100, createAd: 100, createKeywords: 100, addNegativeKeywords: 50 },
    ...{ setStatus: 100, setBudget: 50, setEndDay: 100, setBid: 50, uploadImage: 20 },
    ...{ listConversions: 20, createConversion: 50, sendResults: 100, createAccount: 100 },
    ...{ findAccounts: 20, setTargets: 200, readTargets: 100, setIntent: 50, placesFileUrl: 20 },
    ...{ placesFile: 20, createPhone: 50, attachPhone: 50 },
  };

  it('are looked for in what every operation throws, more than 1,000 times', () => {
    expect(Object.keys(REFUSED).sort()).toEqual([...NAMES].sort());
    const least = Object.values(REFUSED).reduce((sum, count) => sum + count, 0);
    expect(least).toBeGreaterThan(1000);
  });

  it.each(Object.entries(REFUSED))(
    'stand in no thrown message and no cause of %s, whatever text of an input holds them',
    (name, least) => {
      const values = ['jo.example@example.com', '+12025550142'];
      let refused = 0;
      for (const { ctx, input } of goodOf(name)) {
        for (const value of values) {
          const attempts = [
            ...[...withEachText(input, () => value)].map((bad) => ({ bad, used: ctx })),
            ...[...withEachText(ctx, () => value)].map((bad) => ({ bad: input, used: bad })),
          ];
          for (const { bad, used } of attempts) {
            const thrown = thrownBy(() => build(name, bad, used as WireContext));
            if (thrown === null) continue;
            refused += 1;
            const said = JSON.stringify([thrown.message, thrown.stack, thrown.cause, thrown]);
            expect(isRefusal(thrown), name).toBe(true);
            expect(said.includes(value), name).toBe(false);
          }
        }
      }
      expect(refused).toBeGreaterThanOrEqual(least);
    },
  );

  it('stand in no address and no body of sendResults, and in no note', () => {
    const request = build('sendResults', { conversionId: 'Won', results: [person] });
    const plain = [...plainForms(person), 'joexample@example.com', '2025550142'];
    expect(plainFound([request.url, String(request.body)], plain)).toEqual([]);
    expect(JSON.stringify(WIRE_NOTES)).not.toMatch(/[\w.+-]+@[\w-]+\.\w/);
  });

  it('a short token is cut out by the name in front of it', () => {
    // The developer token has a dozen characters: no pattern for long words sees it.
    for (const Message of [
      'DeveloperToken: BBD37VB98XYZ',
      'The developer token = "BBD37VB98XYZ" is not valid.',
      '{"DeveloperToken":"BBD37VB98XYZ"}',
      '<DeveloperToken>BBD37VB98XYZ</DeveloperToken>',
      "AuthenticationToken='BBD37VB98XYZ'",
      'https://example.com/?access_token=BBD37VB98XYZ&a=b',
      'refresh_token : BBD37VB98XYZ',
      'Authorization: Bearer BBD37VB98XYZ',
      "The developer token 'BBD37VB98XYZ' is not valid.",
      String.raw`{\"DeveloperToken\":\"BBD37VB98XYZ\"}`,
      'https://example.com/?DeveloperToken%3DBBD37VB98XYZ',
    ]) {
      const answer = parse('setStatus', PAUSE, respond({ Errors: [{ Code: 105, Message }] }, 400));
      expect(errorOf(answer).message, Message).not.toContain('BBD37');
    }
    const Message = 'Authentication token expired. Please renew it or obtain a new token.';
    const answer = parse('setStatus', PAUSE, respond({ Errors: [{ Code: 109, Message }] }, 400));
    expect(errorOf(answer).message).toBe(Message);
  });
});

// ---------- 7 ----------

describe('7. the contract', () => {
  const POLICY = { Code: 1042, Message: 'No.' };

  it('says "unknown" when an id stands beside the error of the whole request', () => {
    const cases: [string, Row[]][] = [
      ['createKeywords', [{ KeywordIds: ['9000000701'] }, { KeywordIds: 'x' }]],
      ['addNegativeKeywords', [{ NegativeKeywordIds: [{ Ids: ['9000000701'] }] }]],
      ['createCampaign', [{ CampaignIds: ['9000000301'] }, { CampaignIds: 7 }]],
      ['createPhone', [{ AdExtensionIdentities: [{ Id: '9' }] }, { AdExtensionIdentities: {} }]],
      ['setTargets', [{ CampaignCriterionIds: ['9'] }, { CampaignCriterionIds: { Id: '9' } }]],
      [
        'createAccount',
        [{ AccountId: '9' }, { AccountId: 'x' }, { CustomerId: '9', AccountId: null }],
      ],
      ['setStatus', [{ PartialErrors: [] }]],
      ['setEndDay', [{ PartialErrors: null }]],
    ];
    for (const [name, bodies] of cases) {
      const { input, ctx } = goodOf(name)[0] as Fixture;
      const alone = parse(name, input, respond({ OperationErrors: [POLICY] }), ctx);
      expect(errorOf(alone), name).toMatchObject({ class: 'policy', outcome: 'not_applied' });
      for (const body of bodies) {
        for (const status of [200, 400]) {
          const response = respond({ ...body, OperationErrors: [POLICY] }, status);
          expect(errorOf(parse(name, input, response, ctx)).outcome, name).toBe('unknown');
        }
      }
    }
  });

  it('says "unknown" for an error that names none of several results', () => {
    const outcomes = (count: number, Index: unknown) => {
      const results = Array.from({ length: count }, (_, i) => result({ key: `r${i}` }));
      const body = { PartialErrors: [{ Index, Code: 5615, Message: 'Not now.' }] };
      const answer = parse('sendResults', { conversionId: 'Won', results }, respond(body));
      return answer.ok
        ? (answer.value as { error: WireError | null }[]).map(({ error }) => error?.outcome)
        : [];
    };
    expect(outcomes(3, null)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(outcomes(3, 3)).toEqual(['unknown', 'unknown', 'unknown']);
    expect(outcomes(3, 1)).toEqual([undefined, 'not_applied', undefined]);
    // One result alone was meant: it was certainly refused.
    expect(outcomes(1, null)).toEqual(['not_applied']);
  });

  /** Lists with the member that holds them and one good row. */
  const LISTS: [string, unknown, string, Row][] = [
    ['listObjects', LIST, 'Campaigns', { Id: '9000000301', Name: 'A', Status: 'Active' }],
    [
      'findByMarker',
      { ...LIST, marker: 'AB12CD34EF56' },
      'Campaigns',
      { Id: '9000000301', Name: 'A [AB12CD34EF56]' },
    ],
    [
      'findAccounts',
      { cursor: null, marker: null },
      'Accounts',
      { Id: '9000000101', CurrencyCode: 'USD', Name: 'A' },
    ],
    [
      'listConversions',
      { cursor: null },
      'ConversionGoals',
      { Id: '1', Name: 'Won', Type: 'OfflineConversion', Status: 'Active' },
    ],
    [
      'readTargets',
      { campaignId: '9000000301', type: 'Location' },
      'CampaignCriterions',
      {
        ...{ Id: '9000000801', CampaignId: '9000000301', Type: 'NegativeCampaignCriterion' },
        ...{ Status: 'Active', Criterion: { Type: 'Location', LocationId: '43000001' } },
      },
    ],
  ];

  it.each(LISTS)(
    '%s gives every row or an error, and never "none" for null',
    (name, input, member, row) => {
      const read = (list: unknown) => parse(name, input, respond({ [member]: list }));
      const count = (answer: ReturnType<typeof read>) =>
        answer.ok ? Object.values(answer.value as Row).find(Array.isArray)?.length : 'error';
      expect(count(read([]))).toBe(0);
      expect(count(read([row, row]))).toBe(2);
      for (const list of [null, undefined, {}, 'x', [row, 'x'], [row, {}], [row, []]]) {
        expect(count(read(list)), JSON.stringify(list)).toBe('error');
      }
    },
  );

  it('listConversions does not pass over a goal whose kind or status cannot be read', () => {
    const goal = { Id: '1', Name: 'Won', Type: 'OfflineConversion', Status: 'Active' };
    for (const change of [{ Type: null }, { Type: undefined }, { Status: null }, { Status: 1 }]) {
      const body = { ConversionGoals: [{ ...goal, ...change }] };
      expect(errorOf(parse('listConversions', { cursor: null }, respond(body))).field).toBe(
        'ConversionGoals',
      );
    }
  });

  it('a campaign that cannot be read looks as if it spends', () => {
    for (const Status of [undefined, null, 'active', 'Suspended', 'BudgetPaused', 'New', 0]) {
      for (const DailyBudget of [undefined, null, '--', -5, 'x', 1e300]) {
        const Campaigns = [{ Id: 9_000_000_301, Status, DailyBudget, BudgetType: 'Other' }];
        expect(parse('listObjects', LIST, respond({ Campaigns }))).toMatchObject({
          value: { items: [{ status: 'active', dailyMinor: null, lifetimeMinor: null }] },
        });
      }
    }
  });

  it('a place that is not in force and an intent that is not certain are never taken for one', () => {
    const read = (type: string, row: Row) =>
      parse(
        'readTargets',
        { campaignId: '9000000301', type },
        respond({ CampaignCriterions: [row] }),
      );
    const wanted = { Id: '1', Type: 'BiddableCampaignCriterion' };
    const Criterion = { Type: 'Location', LocationId: '43000001' };
    for (const Status of [undefined, null, 'Paused', 'Deleted', 'active']) {
      expect(read('Location', { ...wanted, Status, Criterion })).toMatchObject({
        value: { places: [{ inForce: false }] },
      });
      const Intent = { Type: 'LocationIntentCriterion', IntentOption: 'PeopleIn' };
      expect(read('LocationIntent', { ...wanted, Status, Criterion: Intent })).toMatchObject({
        value: { intent: { option: 'other' } },
      });
    }
    // An excluded place must not come back as a wanted one, nor disappear.
    for (const Type of [undefined, null, 'CampaignCriterion', 'Negative']) {
      expect(read('Location', { ...wanted, Type, Status: 'Active', Criterion }).ok).toBe(false);
    }
  });

  it('spending that cannot be read makes the report an error', () => {
    for (const spend of ['--', '', ' ', '-1.00', '1e3', '12,50', '$5', 'NaN', '"1,23"', 'null']) {
      const text = REPORT_HEAD + REPORT_ROW + REPORT_ROW.replace('12.50', spend);
      expect(errorOf(report(zipped(text))).code, spend).toBe('report_unreadable');
    }
    for (const text of ['', '\n', HTML, REPORT_HEAD.replace('Spend', 'Cost')]) {
      expect(errorOf(report(zipped(text))).code).toBe('report_unreadable');
    }
  });

  it('setTargets never leaves a campaign open to the world and calls it done', () => {
    const { targeting } = buildInput('setTargets') as { targeting: { places: unknown[] } };
    const place = targeting.places[0];
    const input = (wanted: unknown[], excluded: unknown[], hasPlace: unknown) => ({
      campaignId: '9000000301',
      hasPlace,
      targeting: { ...targeting, places: wanted, excludedPlaces: excluded },
    });
    for (const [wanted, excluded, hasPlace] of [
      [[], [], true],
      [[], [], false],
      [[], [place], false],
      [[], [place], undefined],
      [[], [place], 'yes'],
    ] as const) {
      const run = () => build('setTargets', input([...wanted], [...excluded], hasPlace));
      const problems = refusalProblems({ code: 'no_place', field: 'targeting.places' }, run);
      expect(problems).toEqual([]);
    }
    const both = input([place], [place], false);
    for (const ids of [['1'], ['1', null], ['1', '0'], ['1', '2', '3'], [], null, 'x']) {
      const answer = parse('setTargets', both, respond({ CampaignCriterionIds: ids }));
      expect(errorOf(answer).outcome, JSON.stringify(ids)).toBe('unknown');
    }
  });

  it('refuses nothing the contract allows without a word in the note', () => {
    const words = 'white space'.repeat(30_000);
    const huge = Number.MAX_SAFE_INTEGER;
    const shortMarker = { marker: 'AB12', name: 'Spring [AB12]' };
    const cases: [string, Row, string, string][] = [
      ['createCampaign', shortMarker, 'bad_marker', '12 characters, no white space'],
      ['createAdGroup', shortMarker, 'bad_marker', '12 characters, no white space'],
      [
        'createAd',
        { marker: 'AB12', finalUrl: 'https://www.example.com/?m=AB12' },
        'bad_marker',
        '12 characters, no white space',
      ],
      ['createAccount', shortMarker, 'bad_marker', '12 characters, no white space'],
      ['createAccount', { currency: 'usd' }, 'bad_currency', 'three capital letters'],
      ['createCampaign', { dailyMinor: huge }, 'bad_amount', 'too large to be sent'],
      ['setBudget', { dailyMinor: huge }, 'bad_amount', 'too large to be sent'],
      [
        'setBid',
        { bid: { strategy: 'target_cost', targetMinor: huge, maxClickMinor: null } },
        'bad_amount',
        'too large to be sent',
      ],
      ['addNegativeKeywords', { texts: [words] }, 'too_large', '262,144 bytes'],
      ['createConversion', { name: 'Won \ud800' }, 'bad_name', 'broken characters'],
      ['sendResults', { conversionId: 'Won \ud800' }, 'bad_name', 'broken characters'],
    ];
    const ctx = { ...CTX, currency: 'KWD', currencyDigits: 3 };
    for (const [name, change, code, said] of cases) {
      const cause = thrownBy(() => build(name, { ...buildInput(name), ...change }, ctx))?.cause;
      expect(cause, name).toMatchObject({ code });
      expect(WIRE_NOTES[name]?.note, name).toContain(said);
    }
  });

  it('refuses an account in what is no currency: it could never be unlinked', () => {
    for (const currency of ['', 'usd', 'US', 'Dollar', 'USD ', '{{secret:x}}']) {
      const run = () => build('createAccount', { ...buildInput('createAccount'), currency });
      expect(refusalProblems({ code: 'bad_currency', field: 'currency' }, run)).toEqual([]);
    }
  });
});

// ---------- 8 ----------

/** Freezes all but the elements of bytes, which cannot be. */
function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !(value instanceof Uint8Array)) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
}
/** Every object that can be reached, with its path. */
function* objectsIn(value: unknown, path: string): Generator<[string, object]> {
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return;
  if (typeof value === 'object') yield [path, value];
  for (const [key, inner] of Object.entries(value)) yield* objectsIn(inner, `${path}.${key}`);
}

describe('8. freezing', () => {
  it('works with a frozen context, input and answer', () => {
    let count = 0;
    for (const name of NAMES) {
      const files = loadFixtures(name).filter(({ kind }) => kind !== 'throws');
      for (const file of files) {
        const { ctx, input } = freeze(file);
        expect(build(name, input, ctx), file.file).toEqual(
          build(name, structuredClone(input), ctx),
        );
        if (file.kind === 'answer' || file.kind === 'error') {
          expect(parse(name, input, file.response, ctx).ok).toBe((file.result as Row).ok);
        }
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(300);
  });

  it('gives out nothing that a caller could change for the next one', () => {
    const open = [...objectsIn(surface, 'index')]
      // The namespace itself cannot be changed; its values are what counts.
      .filter(([path, value]) => path !== 'index' && !Object.isFrozen(value))
      .map(([path]) => path);
    expect(open).toEqual([]);
    expect([...objectsIn(surface, 'index')].length).toBeGreaterThan(60);
  });

  it('keeps its limits when a caller tries to lift them', () => {
    const bytesOver = new Uint8Array(IMAGE_LIMITS.maxBytes + 1);
    const picture = { ...buildInput('uploadImage'), bytes: bytesOver };
    expect(() => Object.assign(IMAGE_LIMITS, { maxBytes: 1e9 })).toThrow(TypeError);
    expect(isRefusal(thrownBy(() => build('uploadImage', picture)))).toBe(true);
    expect(() => (wire.hosts as string[]).push('example.com')).toThrow(TypeError);
  });

  it('makes a request that shares nothing with the next one', () => {
    for (const name of NAMES) {
      const { ctx, input } = goodOf(name)[0] as Fixture;
      const first = build(name, input, ctx) as unknown as { headers: Row; secrets: string[] };
      const before = structuredClone(first);
      first.headers.Authorization = 'none';
      first.secrets.push('clientId');
      expect(build(name, input, ctx), name).toEqual(before);
      const none = respond('', 503);
      const answer = parse(name, input, none, ctx);
      const same = structuredClone(answer);
      for (const [, value] of objectsIn(answer, 'answer')) Object.assign(value, { class: 'x' });
      expect(parse(name, input, none, ctx), name).toEqual(same);
    }
  });
});
