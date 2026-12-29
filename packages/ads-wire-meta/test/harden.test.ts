// @vitest-environment node
// Attacks on the whole package, by somebody who did not build it (TADFS13). Every name says what is
// tried; the inputs are those of the fixtures, broken in one place at a time.
import { describe, expect, it } from 'vitest';
import { accountOf } from '../src/account-of.ts';
import type {
  WireAnswer,
  WireContext,
  WireRequest,
  WireResponse,
  WireResult,
} from '../src/index.ts';
import { metaAds, metaInstagram, metaLeadSubscription, WIRE_NOTES, wire } from '../src/index.ts';
import { webLink } from '../src/media.ts';
import { digits } from '../src/request.ts';
import currencies from '../src/vendor/currencies.json' with { type: 'json' };
import { errorOf, goodOf, queryOf, respond, unreadable } from './answer.ts';
import { brokenAnswers, FAKE_TOKEN } from './broken.ts';
import { defaultContext } from './conformance/context.ts';
import { EFFECTS as CONTRACT_EFFECTS, EXTRA_EFFECTS } from './conformance/run.ts';
import {
  adGroupInput,
  bid,
  bodyOf,
  campaignInput,
  place,
  radius,
  targeting,
} from './create-inputs.ts';
import { fixtureFiles } from './fixture-files.ts';

type Input = Record<string, unknown>;
interface AnyOperation {
  build(ctx: WireContext, input: unknown): WireRequest;
  parse(ctx: WireContext, input: unknown, response: WireResponse): WireAnswer<unknown>;
}
const operations = {
  ...wire.operations,
  ...wire.manager,
  ...metaAds,
  ...metaInstagram,
  ...metaLeadSubscription,
} as unknown as Record<string, AnyOperation>;
// The extras last, so that the seeds of the others stay as they were.
const EFFECTS = { ...CONTRACT_EFFECTS, ...EXTRA_EFFECTS };
const NAMES = Object.keys(EFFECTS);
const op = (name: string): AnyOperation => {
  const found = operations[name];
  if (!found) throw new Error(`${name} is not built`);
  return found;
};

/** A fixture's value with its bytes as bytes. */
const revive = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (_key, part) =>
    typeof part?.$bytes === 'string' ? Uint8Array.from(Buffer.from(part.$bytes, 'base64')) : part,
  );

interface Fixture {
  ctx?: Partial<WireContext>;
  input: Input;
  response: { status: number; headers: Record<string, string>; body?: unknown };
}
const read = (kind: 'build' | 'answer') =>
  fixtureFiles<Fixture>(kind).map(([file, fixture]) => ({
    file,
    name: file.split('/')[0] ?? '',
    ctx: { ...defaultContext, ...fixture.ctx },
    input: revive(fixture.input),
    response: fixture.response,
  }));
const builds = read('build');
const answers = read('answer');
const of = (name: string) => {
  const found = builds.find((one) => one.name === name);
  if (!found) throw new Error(`no fixture of ${name}`);
  return found;
};

const ofFile = (wanted: string) => {
  const found = builds.find(({ file }) => file === wanted);
  if (!found) throw new Error(`no fixture ${wanted}`);
  return found;
};

type Path = readonly string[];
/** Every text in a value with the way to it; bytes are none. */
function texts(value: unknown, path: Path = []): [Path, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return [];
  return Object.entries(value).flatMap(([name, inner]) => texts(inner, [...path, name]));
}
/** A copy with something else at the end of the way. */
function put<T>(value: T, [name, ...rest]: Path, what: unknown): T {
  if (name === undefined) return what as T;
  const copy = Array.isArray(value) ? [...value] : { ...value };
  (copy as Input)[name] = put((value as Input)[name], rest, what);
  return copy as T;
}

/** The request, or null when it was refused with a TypeError; anything else fails the test. */
function tryBuild(name: string, ctx: WireContext, input: unknown): WireRequest | null {
  try {
    return op(name).build(ctx, input);
  } catch (error) {
    if (error instanceof TypeError) return null;
    throw error;
  }
}

const isId = (path: Path) => path.some((name) => /^id$|Ids?$/.test(name));
const secretsIn = ({ url, headers }: WireRequest) =>
  [url, ...Object.values(headers)].flatMap((text) => text.match(/\{\{secret:[^{}]*\}\}/g) ?? []);

const BAD_IDS = [
  ...['1/act_9999', '1?act=9999', '1#x', '..', '../act_9999', '1%2f..%2fact_9999', 'act_9999'],
  ...['٣٤٥', '１００１', '1\n', ' 1', '-1', '1e3', '0', '01001', '', '{{secret:oauthAccessToken}}'],
  '9'.repeat(21),
  '9'.repeat(100_000),
];

describe('ids and the account', () => {
  it.each(BAD_IDS.map((id) => [id.slice(0, 30), id]))(
    'harden: the id %j in every place of an id never changes an address or the account',
    (_shown, bad) => {
      let refused = 0;
      const changed: string[] = [];
      for (const { file, name, ctx, input } of builds) {
        const good = op(name).build(ctx, input);
        const tries: [WireContext, Input, string][] = [
          ...texts(input)
            .filter(([path]) => isId(path))
            .map(([path]): [WireContext, Input, string] => [
              ctx,
              put(input, path, bad),
              path.join('.'),
            ]),
          [{ ...ctx, accountId: bad }, input, 'ctx.accountId'],
          [{ ...ctx, identityId: bad }, input, 'ctx.identityId'],
        ];
        for (const [context, broken, where] of tries) {
          const made = tryBuild(name, context, broken);
          if (made === null) refused += 1;
          else if (made.url !== good.url || accountOf(made) !== accountOf(good)) {
            changed.push(`${file} ${where}`);
          }
        }
      }
      expect(changed).toEqual([]);
      expect(refused).toBeGreaterThan(80);
    },
  );

  it('harden: an id with a zero in front or over 64 bits throws, for one account could pass for two', () => {
    for (const id of ['01001', '0', '00', '9'.repeat(21)])
      expect(() => digits(id)).toThrow(TypeError);
    expect(digits('18446744073709551615')).toBe('18446744073709551615');
  });

  it('harden: a bare id that lost digits, a list, 0 and a number too long are no ids in an answer', () => {
    const ids = [
      '1.5e19',
      '12345678901234567.5',
      '["5"]',
      '[["5"]]',
      '0',
      '"0"',
      '-5',
      '"٣"',
      'true',
    ];
    for (const id of [...ids, `"${'9'.repeat(21)}"`, '{"toString":"5"}']) {
      const answer = op('createCampaign').parse(defaultContext, {}, respond(`{"id":${id}}`));
      expect(errorOf(answer), id).toMatchObject(unreadable);
    }
    const lead = `{"id":"1","form_id":"2","created_time":"2026-12-22T10:00:00+0000","field_data":[]`;
    const read = op('getLead').parse(defaultContext, {}, respond(`${lead},"ad_id":1.5e19}`));
    expect(goodOf(read)).toMatchObject({ id: '1', adId: null });
    const hook = `{"object":"page","entry":[{"id":"1","changes":[{"field":"leadgen","value":{"leadgen_id":1.5e19}}]}]}`;
    expect(wire.leadHook?.read(new TextEncoder().encode(hook))).toBeNull();
  });
});

const LISTS = builds.filter(({ input }) => 'cursor' in input);
const CURSORS = [
  ...['a&after=b', 'a#b', '../../act_9999', '%2Fact_9999', 'act_9999', '{"account_id":"9999"}'],
  ...['{{secret:oauthAccessToken}}', 'x&access_token=y', '["act_9999"]', 'a\r\nb: c', '٣ 😀', '0'],
];

describe('cursors, the text of the vendor', () => {
  it.each(CURSORS)('harden: the cursor %j stays inside its own part of every address', (cursor) => {
    expect(new Set(LISTS.map(({ name }) => name)).size).toBe(10);
    for (const { name, ctx, input } of LISTS) {
      const first = op(name).build(ctx, { ...input, cursor: null });
      const next = op(name).build(ctx, { ...input, cursor });
      const { after, ...rest } = queryOf(next.url);
      expect(after).toBe(cursor);
      expect(rest).toEqual(queryOf(first.url));
      expect(next.url.split('?')[0]).toBe(first.url.split('?')[0]);
      expect(accountOf(next)).toBe(accountOf(first));
      expect(secretsIn(next)).toEqual(secretsIn(first));
    }
  });

  it('harden: a cursor that is absent, empty, no text or endless throws and never asks for the first page', () => {
    for (const cursor of [undefined, '', 0, 7, {}, [], false, 'x'.repeat(20_000)]) {
      for (const { file, name, ctx, input } of LISTS) {
        expect(() => op(name).build(ctx, { ...input, cursor }), file).toThrow(TypeError);
      }
    }
  });

  it('harden: a next page that is the same page is an error in every list, not read for ever', () => {
    const page = { data: [], paging: { cursors: { after: 'c1' }, next: 'https://x.example' } };
    for (const { file, name, ctx, input } of LISTS) {
      const parse = (cursor: string | null) =>
        op(name).parse(ctx, { ...input, cursor }, respond(page));
      expect(goodOf(parse(null)), file).toEqual({ items: [], nextCursor: 'c1' });
      expect(goodOf(parse('c0')), file).toEqual({ items: [], nextCursor: 'c1' });
      expect(errorOf(parse('c1')), file).toMatchObject(unreadable);
    }
  });
});

describe('placeholders and links', () => {
  it.each(['{{secret:oauthAccessToken}}', '{{secret:clientId}}', '{{secret:', '}}{{secret:x}}'])(
    'harden: %j in any text of an input puts no secret into address or header',
    (placeholder) => {
      let sent = 0;
      for (const { file, name, ctx, input } of builds) {
        const good = op(name).build(ctx, input);
        for (const [path, text] of texts(input)) {
          for (const bad of [`${placeholder}${text}`, `${text}${placeholder}`, placeholder]) {
            const made = tryBuild(name, ctx, put(input, path, bad));
            if (made === null) continue;
            sent += 1;
            expect(secretsIn(made), `${file} ${path}`).toEqual(secretsIn(good));
            expect(made.secrets).toEqual(good.secrets);
            expect(made.headers).toEqual(good.headers);
          }
        }
      }
      // Names, texts and links of an ad may hold it: the gate never looks into a body.
      expect(sent).toBeGreaterThan(50);
    },
  );

  it.each([
    ...['https://shop.example@evil.example/', 'https://a.example\\@evil.example/', 'https://?x=1'],
    ...[
      'https://a.example/\u0000',
      'https://a.example/\u0085b',
      'https://[',
      'https://a.example:x/',
    ],
    ...['javascript:alert(1)', '//a.example', 'https:a.example', ' https://a.example', ''],
  ])('harden: the link %j goes into no ad, video or lead form', (link) => {
    const bad = (name: string, member: string) => {
      const { ctx, input } = of(name);
      expect(() => op(name).build(ctx, { ...input, [member]: link }), name).toThrow(TypeError);
    };
    expect(of('createAd').input.leadFormId).toBeNull();
    bad('createAd', 'finalUrl');
    bad('uploadVideo', 'url');
    bad('createLeadForm', 'privacyUrl');
    bad('createLeadForm', 'thankYouUrl');
  });

  it("harden: ordinary links pass unchanged, an @ after the host and Meta's own marks too", () => {
    const { ctx, input } = of('createAd');
    for (const finalUrl of [
      'https://example.com/@shop?to=a@b.example#x',
      'http://example.com:8080/?ad={{ad.id}}',
      'https://münchen.example/ä',
    ]) {
      expect(op('createAd').build(ctx, { ...input, finalUrl }).body).toContain(finalUrl);
    }
  });

  it('harden: a link whose host has an umlaut stays good however often links were checked', () => {
    // `URL.canParse` of Node 22 answers false for it from about the 4,300th call of a process on.
    const link = 'https://münchen.example/ä';
    let refused = 0;
    for (let n = 0; n < 20_000; n++) {
      try {
        webLink(link);
      } catch {
        refused++;
      }
    }
    expect(refused).toBe(0);
    expect(() => webLink('https://exa mple.com/')).toThrow(TypeError);
    expect(() => webLink('https://[')).toThrow(TypeError);
  });

  it('harden: half a character in a text throws, the same sign as words does not', () => {
    const name = (text: string) => ({ ...campaignInput(), name: `${text} [k3x9m2p7q4wd]` });
    const build = (text: string) => op('createCampaign').build(defaultContext, name(text));
    for (const text of ['a\ud83d', '\\\ud83d', '\udc00b'])
      expect(() => build(text)).toThrow(TypeError);
    for (const text of ['a😀', 'C:\\ud83d', '\\\\ud83d']) {
      expect(bodyOf(build(text)).name).toBe(`${text} [k3x9m2p7q4wd]`);
    }
  });
});

/** What an answer must say before a change counts as made, read here once more and by itself. */
const PROOF: Record<string, (json: Input, value: Input, text: string, sent: number) => boolean> = {
  ...Object.fromEntries(
    [
      ...['createCampaign', 'createAdGroup', 'createAd', 'createLeadForm', 'createConversion'],
      ...['createPageInstagram', 'createAdOnInstagram'],
    ].map((name) => [
      name,
      (json: Input, { id }: Input, text: string) => isProof(json.id, id, text),
    ]),
  ),
  uploadVideo: (json, { id }, text) =>
    isProof(json.id, id, text) || isProof(json.video_id, id, text),
  uploadImage: (_json, { id }, text) => typeof id === 'string' && text.includes(`"hash":"${id}"`),
  createAccount: (json, { accountId }, text) => isProof(json.account_id, accountId, text),
  requestIdentity: ({ access_status: status }) => status === 'PENDING' || status === 'CONFIRMED',
  sendResults: (json, _value, _text, sent) => Number(json.events_received) === sent,
};
/** The id came out as it stands in the answer, digit for digit. */
const isProof = (sent: unknown, id: unknown, text: string) =>
  (typeof sent === 'string' || typeof sent === 'number') &&
  /^[1-9]\d{0,19}$/.test(String(id)) &&
  text.includes(String(id));
const saysSuccess = ({ success }: Input) => success === true || success === 'true';

const isSet = (value: unknown): value is Input => typeof value === 'object' && value !== null;
function jsonOf(text: string): Input {
  try {
    const json: unknown = JSON.parse(text);
    return isSet(json) ? json : {};
  } catch {
    return {};
  }
}

describe('broken answers', () => {
  it.each(NAMES)(
    'harden: 5,000 broken answers of %s, never a throw or a false certainty',
    (name) => {
      const samples = answers.filter((one) => one.name === name && one.response.body !== undefined);
      const { ctx, input } = samples[0] ?? of(name);
      const wrong: string[] = [];
      let good = 0;
      const seed = 1_300 + NAMES.indexOf(name);
      for (const response of brokenAnswers(
        seed,
        5_000,
        samples.map((one) => one.response.body),
      )) {
        const answer = op(name).parse(ctx, input, response);
        const text = new TextDecoder().decode(response.body);
        const json = jsonOf(text);
        const is4xx = response.status >= 400 && response.status < 500;
        const isGood = response.status >= 200 && response.status < 300;
        const complain = (what: string) => wrong.push(`${what}: ${response.status} ${text}`);
        const results = name === 'sendResults' && answer.ok ? (answer.value as SentResult[]) : [];
        const sent = results.filter(({ error }) => error?.outcome !== 'not_applied');
        const errors = answer.ok ? sent.flatMap(({ error }) => error ?? []) : [answer.error];
        if (errors.length === 0) {
          good += 1;
          // The one error that is a value: the object does not exist.
          const isAbsent = answer.ok && answer.value === null;
          if (
            isAbsent &&
            !(
              response.status >= 200 &&
              response.status < 500 &&
              isSet(json.error) &&
              Number(json.error.code) === 803
            )
          ) {
            complain('absent without proof');
          }
          const isError = !isGood || (json.error ?? null) !== null;
          if (!isAbsent && isError) complain('an error as a success');
          const proof = PROOF[name] ?? saysSuccess;
          const value = answer.ok && isSet(answer.value) ? answer.value : {};
          if (EFFECTS[name] === 'change' && !proof(json, value, text, sent.length)) {
            complain('a change without proof');
          }
        }
        for (const error of errors) {
          const isRefusal = is4xx && isSet(json.error) && Number.isInteger(Number(json.error.code));
          if (error.outcome === 'not_applied' && !isRefusal) complain('certain without a refusal');
          if (JSON.stringify(error).includes(FAKE_TOKEN)) complain('a token');
        }
      }
      expect(wrong.slice(0, 5)).toEqual([]);
      // The run reaches the reading itself: some faults hit what may be absent. Of the one word that
      // `requestIdentity` reads every fault is fatal.
      expect(good > 0).toBe(name !== 'requestIdentity');
    },
  );

  const CHANGES = NAMES.filter((name) => EFFECTS[name] === 'change');
  it.each([200, 201, 302, 100, 0, Number.NaN, 500, 599])(
    'harden: an error of a known code beside status %d leaves every change open',
    (status) => {
      for (const name of CHANGES) {
        const { ctx, input } =
          name === 'sendResults' ? ofFile('sendResults/build-won.json') : of(name);
        // The proof stands beside the error, so the change may have been made.
        const both = {
          ...{ id: '5', video_id: '5', account_id: '5', success: true, access_status: 'PENDING' },
          ...{ images: { a: { hash: 'ab' } }, events_received: 1 },
          error: { code: 100, message: 'no' },
        };
        const answer = op(name).parse(ctx, input, respond(both, status));
        const errors = answer.ok
          ? (answer.value as SentResult[]).flatMap(({ error }) => error ?? [])
          : [answer.error];
        expect(errors.length, name).toBeGreaterThan(0);
        for (const error of errors.filter(({ code }) => code === '100')) {
          expect(error, name).toMatchObject({ class: 'invalid', outcome: 'unknown' });
        }
        expect(
          errors.some(({ code }) => code === '100'),
          name,
        ).toBe(true);
      }
    },
  );

  it.each(['', '{}', '[]', 'null', 'true', '{"data":[]}', '{"success":false}', '{"id":null}'])(
    'harden: status 200 with the body %j proves no change',
    (body) => {
      for (const name of CHANGES.filter((one) => one !== 'sendResults')) {
        const { ctx, input } = of(name);
        expect(errorOf(op(name).parse(ctx, input, respond(body))), name).toMatchObject(unreadable);
      }
    },
  );

  it('harden: a wait of years in a broken header is cut to one day', () => {
    const waitOf = (minutes: number) => {
      const usage = JSON.stringify({ 1: [{ estimated_time_to_regain_access: minutes }] });
      const headers = { 'x-business-use-case-usage': usage };
      const response = { ...respond({ error: { code: 4 } }, 400), headers };
      return errorOf(op('getAccount').parse(defaultContext, {}, response)).retryAfterMs;
    };
    expect(waitOf(1_440)).toBe(86_400_000);
    for (const minutes of [1_441, 1e9, 1.5e11]) expect(waitOf(minutes)).toBe(86_400_000);
  });
});

type SentResult = { key: string; error: ReturnType<typeof errorOf> | null };

const inCurrency = (currency: string, currencyDigits: number): WireContext => ({
  ...defaultContext,
  currency,
  currencyDigits,
});
const ownDigits: Record<string, number> = currencies.digits;
const META = [...currencies.whole, ...currencies.hundredths];
const LISTED = META.filter((code) => Object.hasOwn(ownDigits, code)).map(
  (code) => [code, ownDigits[code] as number, currencies.whole.includes(code) ? 0 : 2] as const,
);
const WITHDRAWN = META.filter((code) => !Object.hasOwn(ownDigits, code));
const badCurrency = { class: 'invalid', code: 'bad_currency', outcome: 'not_applied' };

describe('amounts', () => {
  const AMOUNTS: [string, (amount: unknown) => WireRequest][] = [
    ['setBudget', (dailyMinor) => made('setBudget', { kind: 'campaign', id: '1', dailyMinor })],
    ['createCampaign', (dailyMinor) => made('createCampaign', { ...campaignInput(), dailyMinor })],
    [
      'createAdGroup',
      (maxClickMinor) =>
        made('createAdGroup', adGroupInput({ bid: { ...bid(), maxClickMinor } as never })),
    ],
    [
      'setBid',
      (targetMinor) =>
        made('setBid', {
          kind: 'ad_group',
          id: '1',
          bid: { ...bid({ strategy: 'target_cost' }), targetMinor },
        }),
    ],
    ['setAccountCap more', (moreMinor) => made('setAccountCap', { moreMinor, spentMinor: 0 })],
    ['setAccountCap spent', (spentMinor) => made('setAccountCap', { moreMinor: 0, spentMinor })],
  ];
  const made = (name: string, input: unknown) => op(name).build(defaultContext, input);

  it.each(AMOUNTS)(
    'harden: huge, negative, fractional and unsafe amounts throw in %s',
    (_n, build) => {
      const unsafe = [2 ** 53, 1e21, Number.MAX_VALUE, Number.POSITIVE_INFINITY, Number.NaN];
      for (const amount of [...unsafe, -1, -0.5, 0.5, 99.99, '100', 100n, [100], {}, true]) {
        expect(() => build(amount), String(amount)).toThrow(TypeError);
      }
      expect(() => build(undefined)).toThrow(TypeError);
      expect(build(1).body).toBeTypeOf('string');
      expect(build(Number.MAX_SAFE_INTEGER).body).not.toMatch(/e\+|\d\.\d*e/);
    },
  );

  const answersOf = (wanted: string) =>
    answers.filter(({ file }) => file === wanted).map((one) => [one.name, one] as const);
  const FIGURES = answersOf('readFigures/answer-usd.json');
  const CAMPAIGNS = answersOf('listObjects/answer-campaign.json');

  it('harden: digits that are not those of the currency throw in every currency of the tables', () => {
    expect([FIGURES.length, CAMPAIGNS.length]).toEqual([1, 1]);
    for (const [code, own, theirs] of LISTED) {
      const budget = (count: number) =>
        op('setBudget').build(inCurrency(code, count), {
          kind: 'campaign',
          id: '1',
          dailyMinor: 1_234_567,
        });
      const want = Number((1_234_567n * 10n ** BigInt(theirs)) / 10n ** BigInt(own));
      expect(bodyOf(budget(own)), code).toEqual({ daily_budget: want });
      for (const wrong of [0, 1, 2, 3, 4].filter((count) => count !== own)) {
        const ctx = inCurrency(code, wrong);
        expect(() => budget(wrong), `${code} ${wrong}`).toThrow(TypeError);
        const cap = { moreMinor: 100, spentMinor: 100 };
        expect(() => op('setAccountCap').build(ctx, cap), code).toThrow(TypeError);
        for (const [name, good] of [...FIGURES, ...CAMPAIGNS]) {
          const answer = op(name).parse(ctx, good.input, respond(good.response.body));
          expect(errorOf(answer), `${name} ${code}`).toMatchObject(badCurrency);
        }
      }
    }
  });

  /** Every operation that sends or reads an amount, with an input that holds or asks for one. */
  const WITH_AMOUNT: [string, unknown, string | null][] = [
    [
      'readFigures',
      { level: 'account', from: '2026-12-01', to: '2026-12-07', cursor: null },
      'readFigures/answer-usd.json',
    ],
    [
      'listObjects',
      { kind: 'campaign', parentId: null, cursor: null },
      'listObjects/answer-campaign.json',
    ],
    ['setBudget', { kind: 'campaign', id: '1', dailyMinor: 1_000 }, null],
    [
      'setBid',
      {
        kind: 'ad_group',
        id: '1',
        bid: { ...bid({ strategy: 'target_cost' }), targetMinor: 1_000 },
      },
      null,
    ],
    ['createCampaign', { ...campaignInput(), dailyMinor: 1_000 }, null],
    ['createAdGroup', adGroupInput({ bid: { ...bid(), maxClickMinor: 1_000 } as never }), null],
    ['setAccountCap', { moreMinor: 1_000, spentMinor: 0 }, null],
    [
      'readSpendByCountry',
      { from: '2026-12-01', to: '2026-12-07', cursor: null },
      'readSpendByCountry/answer.json',
    ],
    ['readAccountCounter', {}, 'readAccountCounter/answer.json'],
  ];
  const refusesAll = (ctx: WireContext) => {
    for (const [name, input, file] of WITH_AMOUNT) {
      expect(() => op(name).build(ctx, input), `${name} ${ctx.currency}`).toThrow(TypeError);
      if (file === null) continue;
      const [[, good] = []] = answersOf(file);
      const answer = op(name).parse(ctx, input, respond(good?.response.body));
      expect(errorOf(answer), `${name} ${ctx.currency}`).toMatchObject(badCurrency);
    }
  };

  it('harden: an unknown currency and a wrong pair are never an amount, sent or read', () => {
    for (const [name, input] of WITH_AMOUNT) {
      expect(() => op(name).build(defaultContext, input), name).not.toThrow();
    }
    for (const digitCount of [0, 2, 3]) refusesAll(inCurrency('QQQ', digitCount));
    refusesAll(inCurrency('BGN', 2));
    refusesAll(inCurrency('USD', 0));
    refusesAll(inCurrency('JPY', 2));
  });

  it('harden: in the six withdrawn codes every amount is an error and a cap reads null', () => {
    expect(WITHDRAWN.sort()).toEqual(['BGN', 'HRK', 'LTL', 'LVL', 'SKK', 'VEF']);
    const { response } =
      answers.find(({ file }) => file === 'getAccount/answer-cap-set.json') ?? {};
    for (const code of WITHDRAWN) {
      for (const digitCount of [0, 1, 2, 3, 4]) refusesAll(inCurrency(code, digitCount));
      const body = { ...(response?.body as Input), currency: code };
      const account = goodOf(op('getAccount').parse(defaultContext, {}, respond(body)));
      expect(account, code).toMatchObject({ currency: code, cap: null });
    }
  });

  it('harden: a cap made of what getAccount read is never under what was spent, in every currency', () => {
    const { response } =
      answers.find(({ file }) => file === 'getAccount/answer-cap-set.json') ?? {};
    for (const [code, own, theirs] of LISTED) {
      for (const spent of [1, 99, 100, 101, 7_654_321]) {
        const body = {
          ...(response?.body as Input),
          ...{ currency: code, spend_cap: '9000000', amount_spent: String(spent) },
        };
        const account = goodOf(op('getAccount').parse(defaultContext, {}, respond(body)));
        const { cap } = account as { cap: { spentMinor: number } };
        const { spend_cap } = bodyOf(
          op('setAccountCap').build(inCurrency(code, own), {
            moreMinor: 0,
            spentMinor: cap.spentMinor,
          }),
        );
        const inTheirs = Math.round(Number(spend_cap) * 10 ** theirs);
        expect(inTheirs, `${code} ${spent}`).toBeGreaterThanOrEqual(spent);
        expect(inTheirs - spent, `${code} ${spent}`).toBeLessThan(100);
      }
    }
  });
});

describe('days', () => {
  const at = (timeZone: string, now = '2026-12-22T12:00:00Z'): WireContext => ({
    ...defaultContext,
    timeZone,
    now,
  });
  const endOf = (endDay: unknown, ctx: WireContext) =>
    bodyOf(op('setEndDay').build(ctx, { campaignId: '1', adGroupIds: ['2'], endDay })).end_time;
  const runOf = (startDay: string, endDay: string, ctx: WireContext) => {
    const { start_time, end_time } = bodyOf(
      op('createAdGroup').build(ctx, adGroupInput({ startDay, endDay })),
    );
    return [start_time, end_time];
  };

  it.each([
    ['Africa/Cairo', '2027-04-30', 'T01:00:00+0300', '2027-04-30T23:59:59+0300'],
    ['Asia/Beirut', '2027-03-28', 'T01:00:00+0300', '2027-03-28T23:59:59+0300'],
    ['America/Havana', '2027-03-14', 'T01:00:00-0400', '2027-03-14T23:59:59-0400'],
    ['America/Santiago', '2027-09-05', 'T01:00:00-0300', '2027-09-05T23:59:59-0300'],
    ['America/Havana', '2027-11-07', 'T00:00:00-0400', '2027-11-07T23:59:59-0500'],
    ['America/New_York', '2027-11-07', 'T00:00:00-0400', '2027-11-07T23:59:59-0500'],
    ['Australia/Lord_Howe', '2027-04-04', 'T00:00:00+1100', '2027-04-04T23:59:59+1030'],
  ])('harden: a run of one day in %s on the clock change of %s', (zone, day, start, end) => {
    expect(runOf(day, day, at(zone))).toEqual([`${day}${start}`, end]);
    // A day that starts late starts late for the leads too.
    const leads = op('listLeads').build(at(zone), { formId: '1', from: day, cursor: null });
    const [{ value }] = JSON.parse(queryOf(leads.url).filtering ?? '');
    expect(value).toBe(Date.parse(`${day}${start.slice(0, -2)}:${start.slice(-2)}`) / 1_000);
  });

  it('harden: a day that a zone left out has neither start nor end', () => {
    const samoa = at('Pacific/Apia', '2011-12-01T00:00:00Z');
    expect(() => endOf('2011-12-30', samoa)).toThrow(TypeError);
    expect(() => runOf('2011-12-30', '2011-12-31', samoa)).toThrow(TypeError);
    expect(endOf('2011-12-29', samoa)).toBe('2011-12-29T23:59:59-1000');
    expect(endOf('2011-12-31', samoa)).toBe('2011-12-31T23:59:59+1400');
  });

  it('harden: 29 February ends in leap years only', () => {
    const now = at('UTC');
    expect(endOf('2028-02-29', now)).toBe('2028-02-29T23:59:59+0000');
    for (const day of ['2027-02-29', '2100-02-29', '2028-02-30']) {
      expect(() => endOf(day, now), day).toThrow(TypeError);
    }
  });

  it('harden: at the turn of the year the last day still runs where it is not over', () => {
    const now = '2027-01-01T03:00:00Z';
    const newYork = at('America/New_York', now);
    expect(runOf('2026-12-31', '2026-12-31', newYork)).toEqual([
      undefined,
      '2026-12-31T23:59:59-0500',
    ]);
    expect(() => runOf('2026-12-31', '2026-12-31', at('Europe/Paris', now))).toThrow(TypeError);
    expect(runOf('2027-01-01', '2027-01-01', newYork)).toEqual([
      '2027-01-01T00:00:00-0500',
      '2027-01-01T23:59:59-0500',
    ]);
  });

  it('harden: an end that is empty, 0, past, broken or the end of the calendar never goes out', () => {
    const ends = ['', '0', 0, null, undefined, false, '1970-01-01', '2026-12-21', '2027-1-5'];
    for (const end of [
      ...ends,
      '٢٠٢٧-٠١-٠٥',
      '2027-01-05T00:00:00Z',
      '+12027-01-05',
      ['2027-01-05'],
    ]) {
      expect(() => endOf(end, at('America/New_York')), String(end)).toThrow(TypeError);
    }
    // The last day of the calendar has a last second as every other day.
    expect(endOf('9999-12-31', at('America/New_York'))).toBe('9999-12-31T23:59:59-0500');
    for (const now of ['', 'now', '2026-12-22', undefined]) {
      expect(() => endOf('2027-01-05', { ...at('UTC'), now } as WireContext)).toThrow(TypeError);
    }
  });
});

describe('results', () => {
  const result = (more: object = {}): WireResult => ({
    key: 'result:1',
    kind: 'won',
    at: '2026-12-22T10:00:00Z',
    valueMinor: 1_250,
    currency: 'USD',
    clickIds: {},
    platformLeadId: null,
    email: 'jane@example.com',
    phone: null,
    consent: 'granted',
    ...more,
  });
  const send = op('sendResults');
  const input = (...results: unknown[]) => ({ conversionId: '7001', results });
  const eventsOf = (...results: unknown[]) =>
    bodyOf(send.build(defaultContext, input(...results))).data;
  const codesOf = (response: WireResponse, ...results: unknown[]) =>
    (goodOf(send.parse(defaultContext, input(...results), response)) as SentResult[]).map(
      ({ key, error }) => [key, error?.code ?? null, error?.outcome ?? null],
    );

  it.each([
    ['a kind we do not know', { kind: 'refunded' }, 'bad_kind'],
    [
      'the name of a method as its kind',
      { kind: 'constructor', platformLeadId: '123456789012345' },
      'bad_kind',
    ],
    ['no kind', { kind: undefined }, 'bad_kind'],
    ['a consent that is denied', { consent: 'denied' }, 'no_consent'],
    ['a consent that is absent', { consent: undefined }, 'no_consent'],
    ['a number as its e-mail', { email: 5 }, 'bad_result'],
    ['a number as its phone', { phone: 16505551212 }, 'bad_result'],
    ['a list as its phone', { phone: ['+16505551212'] }, 'bad_result'],
    [
      'a number as its phone, with a lead id',
      { phone: 5, platformLeadId: '123456789012345' },
      'bad_result',
    ],
    ['no click ids at all', { clickIds: null }, 'bad_result'],
  ])('harden: a result with %s is refused alone and never goes out as won', (_what, more, code) => {
    const list = [result({ key: 'a' }), result({ key: 'b', ...more }), result({ key: 'c' })];
    expect(eventsOf(...list).map((event: Input) => event.event_id)).toEqual(['a', 'c']);
    expect(codesOf(respond({ events_received: 2 }), ...list)).toEqual([
      ['a', null, null],
      ['b', code, 'not_applied'],
      ['c', null, null],
    ]);
  });

  it('harden: refused, too old and good results together, with equal keys, each keep their answer', () => {
    const list = [
      result({ key: 'same' }),
      result({ key: 'same', at: '2026-12-01T00:00:00Z' }),
      result({ key: 'same', kind: 'lost' }),
      result({ key: 'same', kind: 'qualified' }),
      result({ key: 'same', at: '2026-12-23T00:00:00Z' }),
      result({ key: 'same', currency: 'usd' }),
      result({ key: 'same' }),
    ];
    const codes = [null, 'too_old', 'not_supported', null, 'in_future', 'bad_currency', null];
    const names = eventsOf(...list).map((event: Input) => event.event_name);
    expect(names).toEqual(['Purchase', 'Lead', 'Purchase']);
    expect(codesOf(respond({ events_received: 3 }), ...list)).toEqual(
      codes.map((code) => ['same', code, code && 'not_applied']),
    );
    // Meta may count two equal ones as one: then nobody can say, and a repeat does no harm.
    expect(codesOf(respond({ events_received: 2 }), ...list)).toEqual(
      codes.map((code) => ['same', code ?? 'count_mismatch', code ? 'not_applied' : 'unknown']),
    );
  });

  it.each([-1, -0.5, 0.5, 2 ** 53, 1e21, Number.NaN, Number.POSITIVE_INFINITY, '100', undefined])(
    'harden: the value %s refuses its result and does not spoil the others',
    (valueMinor) => {
      const list = [result({ key: 'a', valueMinor }), result({ key: 'b' })];
      expect(eventsOf(...list)).toHaveLength(1);
      expect(codesOf(respond({ events_received: 1 }), ...list)[0]?.[1]).toBe('bad_value');
    },
  );

  it('harden: a row of 200,000 blanks in an e-mail or phone does not stop the server', () => {
    const blanks = ' '.repeat(200_000);
    const list = [
      result({ key: 'a', email: `a${blanks}b@example.com` }),
      result({ key: 'b', phone: `+1${blanks}6505551212` }),
      result({ key: 'c', email: `${blanks}jane@example.com${blanks}` }),
    ];
    const start = performance.now();
    const events = eventsOf(...list);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(events.map((event: Input) => event.event_id)).toEqual(['b', 'c']);
    expect(events[1].user_data.em).toEqual(eventsOf(result())[0].user_data.em);
  });
});

describe('the size of a request', () => {
  it('harden: every text of every operation grown by 100,000 characters fits the limit or throws', () => {
    const tried = new Set<string>();
    let refused = 0;
    for (const { file, name, ctx, input } of builds) {
      for (const [path, text] of texts(input)) {
        const where = `${name} ${path}`;
        if (tried.has(where)) continue;
        tried.add(where);
        // At the front of a name, whose end is the marker, and behind a link. 3 bytes each.
        for (const bad of [`${'界'.repeat(100_000)}${text}`, `${text}${'界'.repeat(100_000)}`]) {
          const made = tryBuild(name, ctx, put(input, path, bad));
          if (made === null) {
            refused += 1;
            continue;
          }
          const size = Buffer.byteLength(made.body ?? '');
          expect(size, `${file} ${path}`).toBeLessThanOrEqual(made.maxRequestBytes ?? 262_144);
          expect(made.url.length, `${file} ${path}`).toBeLessThanOrEqual(16_384);
        }
      }
    }
    expect(refused).toBeGreaterThan(150);
  });

  it('harden: thousands of places or interests throw, the greatest that fits goes out', () => {
    const adSet = (count: number) =>
      op('createAdGroup').build(
        defaultContext,
        adGroupInput({
          targeting: targeting({
            places: Array.from({ length: count }, (_, i) => place(`city:US:${100_000 + i}`)),
          }),
        }),
      );
    // An entry is `{"key":"100000"}` and a comma.
    const spare = 262_144 - Buffer.byteLength(adSet(1).body ?? '');
    const most = 1 + Math.floor(spare / 17);
    expect(Buffer.byteLength(adSet(most).body ?? '')).toBeLessThanOrEqual(262_144);
    expect(() => adSet(most + 1)).toThrow('262144 bytes');
    const targets = Array.from({ length: 20_000 }, (_, i) => ({
      facet: 'interest' as const,
      id: String(6_003_000_000_000 + i),
      label: '',
    }));
    const many = adGroupInput({ targeting: targeting({ targets }) });
    expect(() => op('createAdGroup').build(defaultContext, many)).toThrow('262144 bytes');
  });

  it('harden: 60,000 places are refused at once and do not stop the server', () => {
    const places = Array.from({ length: 60_000 }, (_, i) => place(`city:US:${100_000 + i}`));
    const input = adGroupInput({ targeting: targeting({ places }) });
    const start = performance.now();
    expect(() => op('createAdGroup').build(defaultContext, input)).toThrow('262144 bytes');
    expect(performance.now() - start).toBeLessThan(2_000);
  });
});

describe('the key against repeats', () => {
  const CREATORS = ['createCampaign', 'createAdGroup', 'createAd', 'createAdOnInstagram'];
  it.each([
    ...['a\nb', 'a\r\nx-evil: 1', 'a\n', '{{secret:oauthAccessToken}}', 'x'.repeat(129), '', ' '],
    ...['é', '٣', 'a,b', 'a\u0000', undefined, null, 5, ['abc'], { a: 1 }],
  ])('harden: the requestId %j throws in every operation that sends it', (requestId) => {
    for (const name of CREATORS) {
      const { ctx, input } = of(name);
      expect(() => op(name).build(ctx, { ...input, requestId }), name).toThrow(TypeError);
    }
  });

  it('harden: no other operation has the header, not even with a requestId in its input', () => {
    for (const { file, name, ctx, input } of builds) {
      const { headers } = op(name).build(ctx, { requestId: 'r1', ...input });
      expect('x-client-idempotent-key' in headers, file).toBe(CREATORS.includes(name));
      for (const value of Object.values(headers)) expect(value).toMatch(/^[\x20-\x7e]+$/);
    }
  });
});

describe('a special category', () => {
  it.each([
    ['a city', { places: [place('city:US:2418779')] }],
    ['a zip', { places: [place('zip:US:10001')] }],
    ['a city behind a country', { places: [place('country:US'), place('city:US:1')] }],
    ['a radius of 24.99 km', { places: [radius(24.99)] }],
    ['a small radius behind a large one', { places: [radius(50), radius(10)] }],
    ['a radius as text', { places: [{ ...radius(1), km: '30' }] }],
    ['a radius that is no number', { places: [radius(Number.NaN)] }],
    ['a radius with a unit', { places: [{ ...radius(10), distance_unit: 'mile' }] }],
    ['a city with a radius', { places: [{ ...place('city:US:1'), km: 40 }] }],
    ['a city named a radius', { places: [{ kind: 'radius', id: 'city:US:1', label: '' }] }],
    ['a city written as a region', { places: [place('region:US:1\ncity:US:1')] }],
    ['all but a city', { excludedPlaces: [place('city:US:1')] }],
    ['all but a small radius', { excludedPlaces: [radius(10)] }],
    ['no place', { places: [] }],
  ])('harden: %s throws with every category, in campaign and ad set', (_what, more) => {
    for (const category of ['housing', 'employment', 'credit'] as const) {
      const input = { targeting: targeting(more as never), categories: [category] };
      const campaign = campaignInput(input);
      expect(() => op('createCampaign').build(defaultContext, campaign)).toThrow(TypeError);
      const adSet = adGroupInput(input);
      expect(() => op('createAdGroup').build(defaultContext, adSet)).toThrow(TypeError);
    }
  });

  it('harden: a category that is no list, unknown or null is never taken for none', () => {
    for (const categories of [undefined, null, [null], ['HOUSING'], ['none'], ['toString']]) {
      const more = { categories } as never;
      expect(() => op('createCampaign').build(defaultContext, campaignInput(more))).toThrow(
        TypeError,
      );
      expect(() => op('createAdGroup').build(defaultContext, adGroupInput(more))).toThrow(
        TypeError,
      );
    }
  });
});

function deepFreeze<T>(value: T): T {
  // Bytes cannot be frozen; they are compared instead.
  if (typeof value !== 'object' || value === null || value instanceof Uint8Array) return value;
  for (const inner of Object.values(value)) deepFreeze(inner);
  return Object.freeze(value);
}

describe('pure functions', () => {
  it.each(NAMES)('harden: frozen inputs of %s are not changed, and two calls are equal', (name) => {
    for (const { file, ctx, input } of builds.filter((one) => one.name === name)) {
      const before = structuredClone({ ctx, input });
      const frozen = [deepFreeze({ ...ctx }), deepFreeze(input)] as const;
      const first = op(name).build(...frozen);
      expect(op(name).build(...frozen), file).toEqual(first);
      expect(op(name).build(before.ctx, before.input), file).toEqual(first);
      expect({ ctx, input }, file).toEqual(before);
      // Whoever changes a request does not change the next one.
      Object.assign(first.headers, { authorization: 'x' });
      expect(op(name).build(...frozen).headers.authorization).toContain('{{secret:');
    }
    for (const { file, ctx, input, response } of answers.filter((one) => one.name === name)) {
      const answer = deepFreeze({ ...respond(response.body ?? {}, response.status) });
      const bytes = answer.body.slice();
      const parse = () => op(name).parse(deepFreeze(ctx), deepFreeze(input), answer);
      expect(parse(), file).toEqual(parse());
      expect(answer.body).toEqual(bytes);
    }
  });
});

describe('an ad with a phone', () => {
  const ad = of('createAd');
  const phone = '+12125550123';
  const image = [{ platformId: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', ratio: '1:1' }];
  const video = [{ platformId: '8001', ratio: '9:16' }];

  it('harden: a phone and a video throw and say why, for the web address would be lost', () => {
    const input = { ...ad.input, leadFormId: null, phone, images: image, videos: video };
    expect(() => op('createAd').build(ad.ctx, input)).toThrow(TypeError);
    expect(() => op('createAd').build(ad.ctx, input)).toThrow(/phone.*video.*web address is lost/);
    expect(WIRE_NOTES.createAd.note).toContain('with a video the wire throws');
  });

  it('harden: a phone with an image keeps both the web address and the number', () => {
    const input = { ...ad.input, leadFormId: null, phone, images: image, videos: [] };
    const { link_data } = bodyOf(op('createAd').build(ad.ctx, input)).creative.object_story_spec;
    expect(link_data.link).toBe(ad.input.finalUrl);
    expect(link_data.call_to_action.value.link).toBe(`tel:${phone}`);
  });

  it('harden: with a video and no phone the web address is on the button', () => {
    const input = { ...ad.input, leadFormId: null, phone: null, images: image, videos: video };
    const made = { ...input, callToAction: 'learn_more' };
    const { video_data } = bodyOf(op('createAd').build(ad.ctx, made)).creative.object_story_spec;
    expect(video_data.call_to_action.value.link).toBe(ad.input.finalUrl);
  });
});
