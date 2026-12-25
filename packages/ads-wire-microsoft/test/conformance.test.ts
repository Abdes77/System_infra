// @vitest-environment node
// The contract, for each of the 31 operations as the package gives them out (Q41.803, Q41.823).
// It prints the table of the operations and the two lines the gate reads.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as surface from '../src/index.ts';
import { NOTE_LISTS } from '../src/notes.ts';
import type {
  SendResultsOutput,
  WireContext,
  WireOperation,
  WireRequest,
  WireResponse,
} from '../src/wire.ts';
import { errorShapeProblems, type Fixture, loadFixtures, runFixtures } from './fixtures.ts';
import { plainForms, plainFound } from './plain.ts';

const { IMAGE_LIMITS, microsoftCall, microsoftTargeting, WIRE_NOTES, wire } = surface;

type Operation = WireOperation<never, unknown>;

const NAMES = {
  operations: [
    ...['listAccounts', 'getAccount', 'listObjects', 'getObject', 'findByMarker', 'findTargets'],
    ...['submitReport', 'pollReport', 'downloadReport', 'createCampaign', 'createAdGroup'],
    ...['createAd', 'createKeywords', 'addNegativeKeywords', 'setStatus', 'setBudget'],
    ...['setEndDay', 'setBid', 'uploadImage', 'listConversions', 'createConversion', 'sendResults'],
  ],
  manager: ['createAccount', 'findAccounts'],
  targeting: ['setTargets', 'readTargets', 'setIntent', 'placesFileUrl', 'placesFile'],
  call: ['createPhone', 'attachPhone'],
};
const ALL = Object.values(NAMES).flat();
/** All that may change something at Microsoft. A new one is written here by hand. */
const CHANGES = [
  ...['createCampaign', 'createAdGroup', 'createAd', 'createKeywords', 'addNegativeKeywords'],
  ...['setStatus', 'setBudget', 'setEndDay', 'setBid', 'uploadImage', 'createConversion'],
  ...['sendResults', 'createAccount', 'setTargets', 'setIntent', 'createPhone', 'attachPhone'],
];
const DOWNLOADS = ['downloadReport', 'placesFile'];
/** Requests that name no account: about the signed-in person, or a file. */
const NAMES_NO_ACCOUNT = ['listAccounts', 'findTargets', 'findAccounts', ...DOWNLOADS];
/** Each item has its own error, so the answer is `ok` although an item is not done. */
const PER_ITEM = ['createKeywords', 'addNegativeKeywords'];

const OPERATIONS = {
  ...wire.operations,
  ...wire.manager,
  ...microsoftTargeting,
  ...microsoftCall,
} as unknown as Record<string, Operation>;
const operationOf = (name: string) => OPERATIONS[name] as Operation;

const FILES = new Map(ALL.map((name) => [name, loadFixtures(name)]));
const filesOf = (name: string) => FILES.get(name) as Fixture[];

interface Built {
  name: string;
  file: string;
  ctx: WireContext;
  input: unknown;
  request: WireRequest;
}
/** Every request the package builds from its fixtures: all files but those that must be refused. */
const REQUESTS = new Map(
  ALL.map((name): [string, Built[]] => [
    name,
    filesOf(name)
      .filter(({ kind }) => kind !== 'throws')
      .map(({ file, ctx, input }) => {
        const request = operationOf(name).build(ctx, input as never);
        return { name, file, ctx, input, request };
      }),
  ]),
);
const requestsOf = (name: string) => REQUESTS.get(name) as Built[];

// ---------- broken answers ----------

const text = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function jsonOf(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body));
  } catch {
    return undefined;
  }
}

/** Wrong for every member that decides about a change: neither a list nor `null` nor an id. */
const WRONG = ['x', true, 7.5, {}];
const DECIDES = /(?:PartialErrors|Ids|Identities|^AccountId)$/;

/** Every id inside the answer replaced by a word. */
const withoutIds = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutIds);
  if (isObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutIds(v)]));
  }
  return typeof value === 'string' && /^[0-9]+$/.test(value) ? 'x' : value;
};

const NOTHING: [string, Uint8Array][] = [
  ['empty', new Uint8Array()],
  ['bytes that are no text', Uint8Array.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28])],
  ['a cut GZip head', Uint8Array.from([0x1f, 0x8b, 0x08, 0x00])],
  ['a cut zip head', Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])],
];
const NO_OBJECT: [string, Uint8Array][] = [[], null, 'text', 7, true].map((value) => [
  `the JSON ${JSON.stringify(value)}`,
  text(value),
]);

/** A good answer cut and with wrong types: at every deciding member alone and at all together. */
function spoiled(good: Uint8Array): [string, Uint8Array][] {
  const cut: [string, Uint8Array][] = [0.25, 0.5, 0.9].map((part) => [
    `cut after ${part}`,
    good.slice(0, Math.floor(good.length * part)),
  ]);
  const value = jsonOf(good);
  if (!isObject(value)) return cut;
  const wrong = WRONG.flatMap((bad): [string, Uint8Array][] => {
    const all = Object.fromEntries(Object.keys(value).map((key) => [key, bad]));
    const single = Object.keys(value).filter((key) => DECIDES.test(key));
    return [
      [`all members ${JSON.stringify(bad)}`, text(all)],
      ...single.map((key): [string, Uint8Array] => [
        `${key} ${JSON.stringify(bad)}`,
        text({ ...value, [key]: bad }),
      ]),
    ];
  });
  return [...cut, [`cut before its end`, good.slice(0, -1)], ...wrong];
}

interface Case {
  /** The file the input is from. */
  file: string;
  what: string;
  ctx: WireContext;
  input: unknown;
  body: Uint8Array;
}

const answersOf = (name: string) =>
  filesOf(name).filter((fixture) => fixture.kind === 'answer' && fixture.response.status === 200);

function brokenAnswers(name: string): Case[] {
  return answersOf(name).flatMap((fixture) => {
    if (fixture.kind !== 'answer') return [];
    const { file, ctx, input, response } = fixture;
    return [...NOTHING, ...NO_OBJECT, ...spoiled(response.body)].map(([what, body]) => {
      return { file, what, ctx, input, body };
    });
  });
}

const responseWith = (
  status: number,
  body: Uint8Array,
  headers: Record<string, string> = {},
): WireResponse => ({ status, headers, body });

/** An answer that has the form of a WireAnswer, or what is wrong with it. */
function shapeOf(answer: unknown): string[] {
  if (!isObject(answer) || typeof answer.ok !== 'boolean') return ['no WireAnswer'];
  const members = answer.ok ? ['ok', 'value'] : ['ok', 'error'];
  if (Object.keys(answer).sort().join() !== members.sort().join()) return ['other members'];
  return errorShapeProblems('answer', answer, undefined);
}

/** Does the answer to a change leave no doubt that it is not known to be done? */
function saysNotDone(name: string, input: unknown, answer: ReturnType<Operation['parse']>) {
  if (name !== 'sendResults') return !answer.ok;
  // Always `ok`: there every entry must have an error, one for each input.
  if (!answer.ok) return false;
  const entries = answer.value as SendResultsOutput;
  const { length } = (input as { results: unknown[] }).results;
  return entries.length === length && entries.every(({ error }) => error !== null);
}

// ---------- the package ----------

describe('the package', () => {
  it('gives out the wire, the notes, the side operations and the limits, and nothing else', () => {
    expect(Object.keys(surface).sort()).toEqual(
      ['IMAGE_LIMITS', 'WIRE_NOTES', 'microsoftCall', 'microsoftTargeting', 'wire'].sort(),
    );
    expect(IMAGE_LIMITS.maxBytes).toBe(76_800);
  });

  it('has exactly the 31 operations', () => {
    expect(Object.keys(wire.operations)).toEqual(NAMES.operations);
    expect(Object.keys(wire.manager ?? {})).toEqual(NAMES.manager);
    expect(Object.keys(microsoftTargeting)).toEqual(NAMES.targeting);
    expect(Object.keys(microsoftCall)).toEqual(NAMES.call);
    expect(new Set(ALL).size).toBe(31);
  });

  it('says what it is', () => {
    const { platform, apiVersion, apiVersionSunset, mediaBy, maxResults, leadHook, hosts } = wire;
    expect({ platform, apiVersion, apiVersionSunset, mediaBy, maxResults, leadHook }).toEqual({
      platform: 'microsoft',
      apiVersion: 'v13',
      apiVersionSunset: null,
      mediaBy: 'bytes',
      maxResults: 350,
      leadHook: null,
    });
    expect(hosts).toEqual([
      'campaign.api.bingads.microsoft.com',
      'reporting.api.bingads.microsoft.com',
      'clientcenter.api.bingads.microsoft.com',
      '*.blob.core.windows.net',
    ]);
  });

  it('changes something only in the operations of the list', () => {
    expect(ALL.filter((name) => operationOf(name).effect === 'change').sort()).toEqual(
      [...CHANGES].sort(),
    );
    expect(ALL.filter((name) => operationOf(name).effect === 'read')).toHaveLength(14);
  });

  it('reads with no PUT or DELETE and at no address of a change', () => {
    const place = ({ request }: Built) => request.url.replace(/[?#].*$/, '').toLowerCase();
    const changing = new Set(CHANGES.flatMap(requestsOf).map(place));
    const reads = ALL.filter((name) => !CHANGES.includes(name)).flatMap(requestsOf);
    expect(changing.size).toBeGreaterThan(8);
    expect(reads.length).toBeGreaterThan(100);
    expect(reads.filter(({ request }) => /^(PUT|PATCH|DELETE)$/.test(request.method))).toEqual([]);
    expect(reads.filter((built) => changing.has(place(built)))).toEqual([]);
  });
});

// ---------- each operation ----------

const PLACEHOLDER = /\{\{secret:(\w+)\}\}/g;
const isOnHosts = (host: string) =>
  wire.hosts.some((allowed) =>
    allowed.startsWith('*.') ? host.endsWith(allowed.slice(1)) : host === allowed,
  );
const bodyBytes = ({ body }: WireRequest) =>
  typeof body === 'string' ? new TextEncoder().encode(body) : (body ?? new Uint8Array());

for (const name of ALL) {
  runFixtures(name, operationOf(name), wire.accountOf);
}

describe.each(ALL)('%s', (name) => {
  const operation = operationOf(name);
  const isChange = CHANGES.includes(name);
  /** One line per request that fails, so that a failure names its file. */
  const failing = (isRight: (built: Built) => boolean) =>
    requestsOf(name)
      .filter((built) => !isRight(built))
      .map(({ file }) => file);

  it('has the three fixtures', () => {
    const kinds = filesOf(name).map(({ kind }) => kind);
    expect(kinds).toEqual(expect.arrayContaining(['build', 'answer', 'error']));
    expect(answersOf(name).length).toBeGreaterThan(0);
  });

  it('builds the same bytes twice and leaves its input as it was', () => {
    // Read anew: the input of REQUESTS went through `build` already, which could have changed it.
    const asWritten = new Map(loadFixtures(name).map((fixture) => [fixture.file, fixture]));
    for (const { file, ctx, input, request } of requestsOf(name)) {
      const fresh = asWritten.get(file) as Fixture;
      const before = { ctx: fresh.ctx, input: fresh.input };
      const again = operation.build(ctx, input as never);
      expect({ ...again, body: null }, file).toEqual({ ...request, body: null });
      expect(Buffer.compare(bodyBytes(again), bodyBytes(request)), file).toBe(0);
      expect({ ctx, input }, file).toEqual(before);
    }
  });

  it('goes to one of the hosts, by https', () => {
    expect(
      failing(({ request }) => {
        const { protocol, hostname, port, username, password } = new URL(request.url);
        const plain = port === '' && username === '' && password === '';
        return protocol === 'https:' && plain && isOnHosts(hostname);
      }),
    ).toEqual([]);
  });

  it('names its secrets, all in the address or the headers and none in the body', () => {
    expect(
      failing(({ request }) => {
        const holders = [request.url, ...Object.values(request.headers)].join('\n');
        const named = [...holders.matchAll(PLACEHOLDER)].map((match) => match[1]);
        const body = new TextDecoder().decode(bodyBytes(request));
        const isSame = [...request.secrets].sort().join() === [...new Set(named)].sort().join();
        const count = DOWNLOADS.includes(name) ? 0 : 2;
        return isSame && request.secrets.length === count && body.match(PLACEHOLDER) === null;
      }),
    ).toEqual([]);
  });

  it('keeps the sizes of the contract', () => {
    expect(
      failing(({ request }) => {
        const { maxResponseBytes: most } = request;
        const isMostRight =
          most === undefined || (Number.isInteger(most) && most > 0 && most <= 8_388_608);
        const isAsked = Object.hasOwn(request, 'maxRequestBytes');
        return bodyBytes(request).length <= 262_144 && isMostRight && !isAsked;
      }),
    ).toEqual([]);
  });

  it('names the account of the context, or none where it cannot', () => {
    expect(
      failing(({ ctx, request }) => {
        const account = wire.accountOf(request);
        return account === ctx.accountId || (account === null && NAMES_NO_ACCOUNT.includes(name));
      }),
    ).toEqual([]);
  });

  it.each([200, 400, 500])('survives every broken answer with the status %i', (status) => {
    const cases = brokenAnswers(name);
    expect(cases.length).toBeGreaterThanOrEqual(NOTHING.length + NO_OBJECT.length + 3);
    const wrong: string[] = [];
    for (const { file, what, ctx, input, body } of cases) {
      const answer = operation.parse(ctx, input as never, responseWith(status, body));
      const problems = shapeOf(answer);
      // A refused read is never an answer, and with 200 one of the services gives a JSON object. A
      // file is no JSON, and one that is cut or a list with a wrong member may still be readable.
      const nothing = NOTHING.some(([said]) => said === what);
      const noObject = !DOWNLOADS.includes(name) && !isObject(jsonOf(body));
      const mustFail = isChange || status !== 200 || nothing || noObject;
      if (isChange && !saysNotDone(name, input, answer)) problems.push('claims a change');
      if (!isChange && mustFail && answer.ok) problems.push('claims an answer');
      wrong.push(...problems.map((problem) => `${file}, ${what}: ${problem}`));
    }
    expect(wrong).toEqual([]);
  });

  it('takes a good answer under the status 400 or 500 for a refusal', () => {
    for (const fixture of answersOf(name)) {
      if (fixture.kind !== 'answer') continue;
      const { file, ctx, input, response } = fixture;
      for (const status of [400, 500]) {
        const answer = operation.parse(ctx, input as never, { ...response, status });
        expect(name === 'sendResults' ? saysNotDone(name, input, answer) : !answer.ok, file).toBe(
          true,
        );
      }
    }
  });
});

describe.each(CHANGES)('%s, in doubt', (name) => {
  const { build, parse } = operationOf(name);

  it('is not done by {}, with a trackingid neither', () => {
    const id = '00000000-0000-4000-8000-000000000001';
    for (const { file, ctx, input } of requestsOf(name)) {
      for (const response of [
        responseWith(200, text({})),
        responseWith(200, text({}), { trackingid: id }),
        responseWith(200, text({ TrackingId: id }), { trackingid: id }),
      ]) {
        const answer = parse(ctx, input as never, response);
        expect(saysNotDone(name, input, answer), file).toBe(true);
        const errors = answer.ok
          ? (answer.value as SendResultsOutput).map(({ error }) => error)
          : [answer.error];
        // What the wire itself held back was certainly not done; all that was sent is in doubt.
        const sent = name === 'sendResults' ? sentCount(build(ctx, input as never)) : 1;
        expect(errors.filter((error) => error?.outcome === 'unknown').length, file).toBe(sent);
      }
    }
  });

  it('gives no id that Microsoft did not give', () => {
    for (const fixture of answersOf(name)) {
      if (fixture.kind !== 'answer') continue;
      const { file, ctx, input, response } = fixture;
      const value = jsonOf(response.body);
      const without = withoutIds(value);
      if (JSON.stringify(without) === JSON.stringify(value)) continue;
      const answer = parse(ctx, input as never, responseWith(200, text(without)));
      const items = answer.ok ? (answer.value as { error: unknown }[]) : [];
      if (answer.ok) expect(PER_ITEM, file).toContain(name);
      expect(
        items.every(({ error }) => error !== null),
        file,
      ).toBe(true);
    }
  });
});

function sentCount(request: WireRequest): number {
  const { OfflineConversions } = JSON.parse(request.body as string);
  return OfflineConversions.length;
}

// ---------- the notes ----------

const here = dirname(fileURLToPath(import.meta.url));
const RESEARCH = readFileSync(
  join(here, '../../../docs/research/advertising-wire-microsoft.md'),
  'utf8',
);

/** `yes` or `no` of the line `Confirmed:` under the heading of the operation. */
function confirmedInResearch(name: string): string | undefined {
  const [, section = ''] = RESEARCH.split(`\n### ${name}\n`);
  return /^Confirmed: (yes|no)\b/m.exec(section.split(/\n##+ /)[0] ?? '')?.[1];
}

/** What is open, in the words of the note: all operations whose note says `confirmed: false`. */
const OPEN_PART: Record<string, string> = {
  listAccounts: 'our reading, for the live check',
  listObjects: 'our reading, for the live check',
  getObject: 'Which code comes with an unknown id is not on the page',
  findByMarker: 'our reading, for the live check',
  submitReport: 'Whose day a row is stands open',
  downloadReport: 'No page names its host',
  createCampaign: 'Open, for the live check: read BiddingScheme and Settings back',
  createAdGroup: 'Open: whether Microsoft takes an end on the day of the start',
  setStatus: 'no page shows the answer of a change that went well',
  setBudget: 'no page shows the answer of a change that went well',
  setEndDay: 'no page shows the answer of a change that went well',
  setBid: 'A TargetCpa that is left out',
  uploadImage: 'Open: one page allows 102,400 characters',
  sendResults: 'No page shows the answer when all went well',
  createAccount: 'one page calls the Aggregator role required',
  findAccounts: 'customers under us is not confirmed',
  addNegativeKeywords:
    'not confirmed: what the list of ids holds when the campaign itself is refused',
  setTargets: 'Which code says that a place is there already is not confirmed',
  readTargets: 'What comes for a campaign without a row is not confirmed',
  setIntent: 'its form is not confirmed',
  placesFile: 'Neither the size of the file nor its host stands on a page',
  createPhone: 'is the form Microsoft wants is not confirmed',
  attachPhone: 'its form is not confirmed',
};

describe('WIRE_NOTES', () => {
  const names = NOTE_LISTS.flatMap((list) => Object.keys(list));

  it('has exactly the 31 names, each from one file', () => {
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    expect([...names].sort()).toEqual([...ALL].sort());
    expect(Object.keys(WIRE_NOTES).sort()).toEqual([...ALL].sort());
  });

  it('joins the notes of every file of src', () => {
    const src = join(here, '../src');
    const lists = readdirSync(src)
      .filter((file) => file.endsWith('.ts') && file !== 'notes.ts')
      .flatMap((file) => [
        ...readFileSync(join(src, file), 'utf8').matchAll(/^export const (\w+_NOTES)\b/gm),
      ])
      .map((match) => match[1] as string);
    const joined = readFileSync(join(src, 'notes.ts'), 'utf8');
    expect(lists).toHaveLength(NOTE_LISTS.length);
    expect(lists.filter((list) => !joined.includes(`  ${list},\n`))).toEqual([]);
  });

  it.each(ALL)('is complete for %s', (name) => {
    const note = WIRE_NOTES[name];
    expect(Object.keys(note ?? {}).sort()).toEqual(['confirmed', 'note', 'page', 'read']);
    expect(note?.page).toMatch(/^https:\/\/learn\.microsoft\.com\/en-us\/advertising\/\S+$/);
    expect(note?.read).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(note?.note.length).toBeGreaterThan(100);
    // What the file says is still there, and what is added stands behind it.
    const own = NOTE_LISTS.find((list) => Object.hasOwn(list, name))?.[name];
    expect(note?.note.startsWith(own?.note ?? '-')).toBe(true);
  });

  it.each(ALL)('confirms %s only where the research document does', (name) => {
    const said = confirmedInResearch(name);
    const note = WIRE_NOTES[name];
    expect(said).toMatch(/^(yes|no)$/);
    if (said === 'no') expect(note?.confirmed).toBe(false);
    // A note may be more careful than the document; then too it says what is open.
    expect(note?.confirmed).toBe(!Object.hasOwn(OPEN_PART, name));
    if (note?.confirmed === false) expect(note.note).toContain(OPEN_PART[name]);
  });

  it('names what is refused, not sent and read differently than one expects', () => {
    const said = (name: string) => WIRE_NOTES[name]?.note ?? '';
    expect(said('sendResults')).toContain(`At most ${wire.maxResults} results`);
    expect(said('sendResults')).toContain(
      'maxResults is measured: the longest entries fit, 50 more do not',
    );
    expect(said('sendResults')).toContain('5612 is transient, and 5613');
    expect(said('submitReport')).toContain('ConcurrentRequestOverLimit');
    expect(said('createCampaign')).toContain('PoliticalCampaignsAreNotSupported');
    expect(said('createAccount')).toContain('Only 1143 and 2204 are of class billing');
    for (const name of ALL) {
      const asksService = ![...DOWNLOADS, 'findTargets'].includes(name);
      expect(said(name).includes('401 is auth, 403 permission and 429 rate'), name).toBe(
        asksService,
      );
    }
  });

  it('says where the account stands in the header alone', () => {
    const HEADER_ONLY = [
      ...['createAdGroup', 'createAd', 'createKeywords', 'addNegativeKeywords'],
      ...['setStatus', 'setEndDay', 'setTargets', 'readTargets', 'setIntent'],
    ];
    for (const name of HEADER_ONLY) {
      expect(WIRE_NOTES[name]?.note, name).toMatch(
        /the account in the header only, so the caller checks that .* in this account/,
      );
      // It is so: with the header taken away, the request names no account.
      const named = requestsOf(name).map(({ request }) =>
        wire.accountOf({ ...request, headers: {} }),
      );
      expect(named, name).toContain(null);
    }
  });

  it('says what a caller must keep to: places in the United States, no change to a total or to own dates', () => {
    const noteOf = (name: string) => WIRE_NOTES[name]?.note ?? '';
    expect(noteOf('setTargets')).toContain('only places in the United States');
    expect(noteOf('setBudget')).toMatch(
      /budget for its whole life is not confirmed.*not sent for one/,
    );
    expect(noteOf('setEndDay')).toMatch(/UseCampaignLevelDates true\) is not confirmed/);
  });

  it('says for budgets and accounts that tax comes on top, and where that stands', () => {
    const withTax = ALL.filter((name) => WIRE_NOTES[name]?.note.includes('Tax comes on top'));
    expect(withTax).toEqual(['createCampaign', 'setBudget', 'createAccount']);
    for (const name of withTax) {
      const { note = '' } = WIRE_NOTES[name] ?? {};
      expect(note).toContain('"The insertion order budget only applies to ad spend"');
      expect(note).toContain('/en-us/advertising/customer-billing-service/insertionorder');
      expect(note).toContain('https://help.ads.microsoft.com/apex/index/3/en/52032');
      expect(note).toContain(
        '"Alaska, Hawaii, and Washington State may be charged in certain areas"',
      );
      expect(note).toContain('not a promise');
      expect(note).toContain('read 2026-12-24');
    }
  });

  it('says what the wire does about codes, statuses and ids', () => {
    const base = requestsOf('getAccount')[0] as Built;
    const classOf = (name: string, status: number, error: object | null) => {
      const { ctx, input } = requestsOf(name)[0] as Built;
      const body = error === null ? {} : { Type: 'ApiFaultDetail', OperationErrors: [error] };
      const answer = operationOf(name).parse(ctx, input as never, responseWith(status, text(body)));
      return answer.ok ? 'ok' : answer.error.class;
    };
    const unknown = { Code: 999_999, Message: 'No such code.' };
    expect(classOf('getAccount', 401, { Code: 117 })).toBe('auth');
    expect(classOf('getAccount', 403, { Code: 117 })).toBe('permission');
    expect(classOf('getAccount', 429, { Code: 106 })).toBe('rate');
    expect(classOf('getAccount', 500, { Code: 106 })).toBe('permission');
    expect(classOf('getAccount', 500, unknown)).toBe('transient');
    expect(classOf('getAccount', 400, unknown)).toBe('invalid');
    expect(classOf('getAccount', 400, { Code: 0 })).toBe('transient');
    expect(classOf('getAccount', 408, null)).toBe('transient');
    expect(classOf('getAccount', 502, null)).toBe('transient');
    expect(classOf('getAccount', 404, null)).toBe('unknown');
    expect(classOf('getAccount', 400, { Code: 207 })).toBe('invalid');
    expect(classOf('getAccount', 400, { Code: 1143 })).toBe('billing');
    expect(classOf('getAccount', 400, { Code: 2204 })).toBe('billing');
    expect(classOf('submitReport', 400, { Code: 207 })).toBe('invalid');
    expect(
      classOf('submitReport', 400, { Code: 207, ErrorCode: 'ConcurrentRequestOverLimit' }),
    ).toBe('rate');
    expect(classOf('createCampaign', 400, { ErrorCode: 'PoliticalCampaignsAreNotSupported' })).toBe(
      'policy',
    );
    // No header of this service names a customer: a missing managerId is no matter there.
    const { getAccount } = wire.operations;
    expect(getAccount.build({ ...base.ctx, managerId: null }, {})).toEqual(base.request);
  });

  it.each(
    ALL.filter((name) => ![...NAMES_NO_ACCOUNT, 'getAccount', 'createAccount'].includes(name)),
  )('says rightly that %s refuses a context without managerId', (name) => {
    const { ctx, input } = requestsOf(name)[0] as Built;
    let cause: unknown;
    try {
      operationOf(name).build({ ...ctx, managerId: null }, input as never);
    } catch (error) {
      cause = (error as TypeError).cause;
    }
    expect(cause).toMatchObject({ code: 'missing_field', field: 'managerId' });
    expect(WIRE_NOTES[name]?.note).toContain('Refused too: a missing managerId');
  });
});

// ---------- what the gate reads ----------

describe('the readings', () => {
  it('has no plain e-mail address or telephone number of a customer in any request', () => {
    const people = requestsOf('sendResults').flatMap(
      ({ input }) =>
        (input as { results: { email: string | null; phone: string | null }[] }).results,
    );
    const forms = [...new Set(people.flatMap(plainForms))];
    const built = [...REQUESTS.values()].flat();
    const hits = built.filter(({ request }) => {
      const body = new TextDecoder().decode(bodyBytes(request));
      // As the wire writes it, and as its reader sees it without the escapes of JSON.
      const values: string[] = [];
      if (body !== '') {
        JSON.parse(body, (_key, value) => {
          if (typeof value === 'string' || typeof value === 'number') values.push(String(value));
          return value;
        });
      }
      const { url, headers } = request;
      return plainFound([url, ...Object.values(headers), body, ...values], forms).length > 0;
    });
    console.log(`Plain contact data: ${hits.length} in ${built.length} requests`);
    expect(hits.map(({ name, file }) => `${name}/${file}`)).toEqual([]);
    // The search had something to look for, and finds it where it does stand.
    expect(forms.length).toBeGreaterThan(10);
    expect(plainFound([JSON.stringify(people)], forms)).not.toEqual([]);
    expect(built.length).toBeGreaterThan(300);
  });

  it('has a build, an answer and an error fixture for all 31 operations', () => {
    const whole = ALL.filter((name) => {
      const kinds = filesOf(name).map(({ kind }) => kind);
      return ['build', 'answer', 'error'].every((kind) => kinds.includes(kind as Fixture['kind']));
    });
    const confirmed = ALL.filter((name) => WIRE_NOTES[name]?.confirmed === true).length;
    const rows = ALL.map((name) => {
      const { page = '', read = '', confirmed: yes = false } = WIRE_NOTES[name] ?? {};
      return `| ${name} | ${page} | ${read} | ${yes ? 'yes' : 'no'} |`;
    });
    console.log(
      [
        '| operation | page | date | confirmed |',
        '| --- | --- | --- | --- |',
        ...rows,
        `KAD14: ${whole.length} of ${ALL.length} operations with build, answer and error fixture; ` +
          `${confirmed} confirmed, ${ALL.length - confirmed} unconfirmed`,
      ].join('\n'),
    );
    expect(whole).toEqual(ALL);
  });
});
