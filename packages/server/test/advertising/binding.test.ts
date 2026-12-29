// @vitest-environment node
// Q41.1103: what may be registered as the binding of a platform, the refusals of our own, and that there is
// one `AdsPlatform` (design 14.3). No database, no network. What the types promise stands in
// `src/advertising/binding.type-cases.ts`, which `pnpm typecheck` holds.
import { readFileSync } from 'node:fs';
import { CAPABILITIES } from '@erp/ads';
import { schemas } from '@erp/api-contract';
import { ADS_PLATFORM_KEYS } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { getTableColumns } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { adsObjects } from '../../../db/src/schema/tenant.ts';
import {
  type AdsBinding,
  AdsBindingError,
  type AdsBindingFault,
  type ApplyFacts,
  type ApplyStep,
  adsBinding,
  applyStep,
  bareOf,
  markWrapped,
  registerAdsBinding,
  setAdsBindingForTests,
} from '../../src/advertising/binding.ts';
import {
  BINDING_MEMBERS,
  OBJECT_MEMBERS,
  ONE_PLATFORM,
} from '../../src/advertising/binding.type-cases.ts';
import { AdsRefusal, refuse } from '../../src/advertising/core/refuse.ts';
import type { WireContext, WireOperation } from '../../src/advertising/wire.ts';
import { ADVERTISING, aBinding, PLATFORMS, type Source, serverSources } from './binding-setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  for (const platform of PLATFORMS) setAdsBindingForTests(platform, null);
});

/** As the wrapper of `platforms/` does it. */
function wrap(bare: AdsBinding): AdsBinding {
  const wrapped = { ...bare };
  markWrapped(wrapped, bare);
  return wrapped;
}

function faultOf(act: () => void): AdsBindingFault | null {
  try {
    act();
    return null;
  } catch (error) {
    if (error instanceof AdsBindingError) return error.code;
    throw error;
  }
}
const register = (binding: AdsBinding) => faultOf(() => registerAdsBinding(binding));

const CTX = {} as WireContext;
const step: ApplyStep = {
  key: 'a',
  operation: {
    effect: 'read',
    build: () => {
      throw new Error('not built here');
    },
    parse: () => ({ ok: true, value: null }),
  },
  input: null,
  objectIds: [{ kind: 'campaign', id: '12' }],
  after: 'repeat',
  keep: () => null,
};
const change = { ...step.operation, effect: 'change' } as WireOperation<never, never>;
const read = step.operation as WireOperation<never, never>;

const traits: NonNullable<AdsBinding['capTraits']> = {
  withoutLimit: 'endless',
  figuresLagMinutes: 60,
  worksAfterMinutes: 15,
  leastLimitMinor: () => 100,
  restartsAt: () => null,
};
const cap = {
  capAvailable: async () => true,
  capCounter: () => step,
  capTraits: traits,
} satisfies Partial<AdsBinding>;

/** Every member there is. */
const FULL: Required<AdsBinding> = {
  ...(aBinding('meta') as Required<AdsBinding>),
  prepare: (_ctx, action) => action,
  leads: {
    pollMinutes: 5,
    subscription: { read: () => step, next: () => ({ kind: 'need', code: 'lead_subscription' }) },
  },
  results: { waitMinutesAfterClick: 0 },
  nextStep: () => null,
  joins: () => false,
  checksBeforeStart: () => [],
  sameId: (a, b) => a === b,
  namesAlways: false,
  figureDays: 30,
  onError: () => null,
  namedAs: (id) => [id],
  idsOf: () => ({}),
  findPlace: async () => [{ id: 'US', label: 'United States', country: 'US' }],
  placeFound: () => ({ country: 'US' }),
  identityRefusal: () => null,
  identityNames: () => step,
  markerSettleMinutes: 1,
  pauseAfterFailedCheck: true,
  tieConversion: change,
  countrySpend: { days: 30, wire: { read } },
  billedUnitMinor: () => 1,
  ...cap,
};

describe('registering a binding', () => {
  it('takes the simplest one of each platform, and one with every member', () => {
    for (const platform of PLATFORMS) {
      expect(adsBinding(platform)).toBeNull();
      const bare = aBinding(platform);
      const wrapped = wrap(bare);
      expect(register(wrapped)).toBeNull();
      expect(adsBinding(platform)).toBe(wrapped);
      expect(bareOf(wrapped)).toBe(bare);
    }
    expect(Object.keys(FULL).sort()).toEqual(Object.keys(BINDING_MEMBERS).sort());
    setAdsBindingForTests('meta', null);
    expect(register(wrap(FULL))).toBeNull();
  });

  it('takes one that polls for leads and has no subscription', () => {
    expect(register(wrap(aBinding('tiktok', { leads: { pollMinutes: 5 } })))).toBeNull();
  });

  it('refuses a bare one, also one that calls itself its own wrapper', () => {
    const bare = aBinding();
    expect(register(bare)).toBe('bare_binding');
    expect(faultOf(() => markWrapped(bare, bare))).toBe('bare_binding');
    expect(register(bare)).toBe('bare_binding');
    // A copy of a wrapped one has lost its mark.
    expect(register({ ...wrap(bare) })).toBe('bare_binding');
    expect(adsBinding('google')).toBeNull();
    expect(bareOf(bare)).toBe(bare);
  });

  it('refuses a second one of a platform, bare or wrapped, and keeps the first', () => {
    const first = wrap(aBinding());
    registerAdsBinding(first);
    expect(register(wrap(aBinding()))).toBe('registered_twice');
    expect(register(first)).toBe('registered_twice');
    expect(register(aBinding())).toBe('bare_binding');
    expect(adsBinding('google')).toBe(first);
  });

  const subscribing = (parts: object) => ({
    leads: { pollMinutes: 5, subscription: parts } as AdsBinding['leads'],
  });
  const spend = (days: number) => ({ countrySpend: { days, wire: { read } } });
  const minutes = (over: Partial<typeof traits>) => ({ ...cap, capTraits: { ...traits, ...over } });
  it.each<[AdsBindingFault, string, Partial<AdsBinding>]>([
    ['not_built', 'a platform we do not have', { platform: 'amazon' }],
    ['not_built', 'a name every object has', { platform: 'constructor' as 'google' }],
    ['unknown_feature', 'no feature key', { feature: 'advertising.nothing' }],
    ['other_feature', "another platform's key", { feature: 'advertising.meta' }],
    ['other_feature', 'a key that is no platform', { feature: 'advertising.text' }],
    ['other_connector', "another platform's connector", { connectorKey: 'meta_ads' }],
    ['other_wire', "another platform's wire", { wire: aBinding('meta').wire }],
    ['figure_days', '0 days', { figureDays: 0 }],
    ['figure_days', '91 days', { figureDays: 91 }],
    ['figure_days', 'half a day', { figureDays: 1.5 }],
    ['figure_days', 'no number', { figureDays: Number.NaN }],
    ['marker_settle_minutes', '0 minutes', { markerSettleMinutes: 0 }],
    ['marker_settle_minutes', '61 minutes', { markerSettleMinutes: 61 }],
    ['country_spend_days', '0 days', spend(0)],
    ['country_spend_days', '91 days', spend(91)],
    ['tie_conversion_effect', 'a tie that is a read', { tieConversion: read }],
    [
      'lead_subscription_incomplete',
      'a judgement without its read',
      subscribing({ next: () => ({ kind: 'nothing' }) }),
    ],
    ['lead_subscription_incomplete', 'a read nobody judges', subscribing({ read: () => step })],
    ['cap_incomplete', 'a cap alone', { capAvailable: cap.capAvailable }],
    ['cap_incomplete', 'without its counter', { ...cap, capCounter: undefined }],
    ['cap_incomplete', 'without its traits', { ...cap, capTraits: undefined }],
    ['cap_minutes', 'a lag below 0', minutes({ figuresLagMinutes: -1 })],
    ['cap_minutes', 'a lag of more than a day', minutes({ figuresLagMinutes: 1441 })],
    ['cap_minutes', 'a delay below 0', minutes({ worksAfterMinutes: -1 })],
    ['cap_minutes', 'a delay of more than a day', minutes({ worksAfterMinutes: 1441 })],
  ])('refuses with %s: %s', (code, _, over) => {
    expect(register(wrap({ ...aBinding(), ...over } as AdsBinding))).toBe(code);
    expect(adsBinding('google')).toBeNull();
  });

  it.each<[string, Partial<AdsBinding>]>([
    ['1', { figureDays: 1, markerSettleMinutes: 1, ...spend(1) }],
    ['the most', { figureDays: 90, markerSettleMinutes: 60, ...spend(90) }],
    ['a cap without delay', minutes({ figuresLagMinutes: 0, worksAfterMinutes: 0 })],
    ['a cap that takes a day', minutes({ figuresLagMinutes: 1440, worksAfterMinutes: 1440 })],
  ])('takes the bounds themselves: %s', (_, over) => {
    expect(register(wrap(aBinding('google', over)))).toBeNull();
  });
});

describe('the subscription to leads', () => {
  /** A whole reading as the wire of Meta gives it, and a binding that alone knows this form. */
  type Seen = { identityId: string; at: string; known: boolean; fields: readonly string[] };
  const readSeen: WireOperation<{ identityId: string }, Seen> = {
    effect: 'read',
    build: (_ctx, { identityId }) => ({
      method: 'GET',
      url: `https://example.com/${identityId}`,
      headers: {},
      secrets: [],
    }),
    parse: (_ctx, _input, { body }) => ({
      ok: true,
      value: Object.freeze(JSON.parse(new TextDecoder().decode(body))),
    }),
  };
  const binding = aBinding('meta', {
    leads: {
      pollMinutes: 5,
      subscription: {
        read: (identityId) =>
          applyStep({
            key: 'page_fields',
            operation: readSeen,
            input: { identityId },
            objectIds: [{ kind: 'identity', id: identityId }],
            after: 'repeat',
            pageId: identityId,
            // Another form than the answer: what `next` gets is not this.
            keep: ({ known }) => ({ known }),
          }),
        next: ({ identityId, answer, readAt }) => {
          const seen = answer as Seen;
          if (!seen.known) return { kind: 'need', code: 'lead_subscription' };
          if (seen.fields.includes('leadgen')) return { kind: 'nothing' };
          return { kind: 'subscribe', input: { identityId, seen }, readAt };
        },
      },
    },
  });
  const AT = '2026-12-25T10:00:00.000Z';

  /** As TADI does it: the read goes out like any other, and its answer goes to `next` unread. */
  function ask(said: Partial<Seen>) {
    const subscription = adsBinding('meta')?.leads?.subscription;
    if (!subscription) throw new Error('no subscription');
    const { operation, input } = subscription.read('7');
    expect(operation.build(CTX, input).url).toBe('https://example.com/7');
    const body = new TextEncoder().encode(
      JSON.stringify({ identityId: '7', at: AT, known: true, fields: [], ...said }),
    );
    const answer = operation.parse(CTX, input, { status: 200, headers: {}, body });
    if (!answer.ok) throw new Error('not read');
    return {
      answer: answer.value,
      step: subscription.next({ identityId: '7', answer: answer.value, readAt: AT }),
    };
  }

  it('hands the answer of `read` to `next` and on to the write, unchanged', () => {
    registerAdsBinding(wrap(binding));
    const { answer, step: asked } = ask({ fields: ['messages'] });
    expect(asked).toEqual({
      kind: 'subscribe',
      input: { identityId: '7', seen: answer },
      readAt: AT,
    });
    // The very object, not a copy of what somebody took out of it.
    expect(asked.kind === 'subscribe' && asked.input.seen).toBe(answer);
  });

  it('writes nothing after an unclear reading, and nothing twice', () => {
    registerAdsBinding(wrap(binding));
    expect(ask({ known: false }).step).toEqual({ kind: 'need', code: 'lead_subscription' });
    expect(ask({ fields: ['messages', 'leadgen'] }).step).toEqual({ kind: 'nothing' });
  });
});

describe('applyStep', () => {
  const { key: _, ...rest } = step;
  it.each([
    'a',
    'open_group',
    'end_day:0197a3c0-0000-7000-8000-000000000001',
    `${'a'.repeat(40)}:${'b'.repeat(40)}`,
  ])('takes the key %s', (key) => {
    expect(applyStep({ ...rest, key })).toEqual({ ...rest, key });
  });
  it.each([
    '',
    'A',
    '1a',
    'a b',
    'a:',
    'a:B',
    'a:b:c',
    'a\n',
    'setEndDay:1',
    'a'.repeat(41),
    `a:${'b'.repeat(41)}`,
  ])('refuses the key %j', (key) => {
    expect(() => applyStep({ ...rest, key })).toThrow(TypeError);
  });
});

describe('refuse', () => {
  const built = (one: ApplyStep): unknown => {
    try {
      one.operation.build(CTX, one.input);
    } catch (error) {
      return error;
    }
    return null;
  };

  it('is a step whose build throws our refusal, and nothing before that', () => {
    const one = refuse('place_not_allowed', 'places');
    expect(applyStep(one)).toBe(one);
    expect(one.operation.effect).toBe('read');
    expect(one.objectIds).toEqual([]);
    const error = built(one);
    expect(error).toBeInstanceOf(AdsRefusal);
    expect(error).toMatchObject({ code: 'place_not_allowed', field: 'places', waits: null });
    // A wire's mistake is a TypeError with a WireError as cause.
    expect(error).not.toBeInstanceOf(TypeError);
    expect((error as Error).cause).toBeUndefined();
  });

  it('names no field unless one is given, and can wait for the funds', () => {
    expect(built(refuse('end_day_unknown'))).toMatchObject({ field: null, waits: null });
    expect(built(refuse('no_cap_yet', undefined, { waits: 'funds' }))).toMatchObject({
      code: 'no_cap_yet',
      field: null,
      waits: 'funds',
    });
  });

  it('is what a binding answers from the facts alone', () => {
    const { nextStep } = aBinding('google', {
      nextStep: (_ctx, _action, facts) =>
        facts.account.origin === 'managed' && facts.places?.some((group) => group.places === null)
          ? refuse('places_unknown')
          : null,
    });
    const facts = {
      account: { origin: 'managed', currency: 'USD', spentMinor: 0, shareLeftMinor: 9523 },
      places: [{ adGroupId: null, planKey: 'c1/g1', places: null }],
    } as unknown as ApplyFacts;
    const next = nextStep?.(CTX, { kind: 'set_account_cap', moreMinor: 1 }, facts, []);
    expect(built(next as ApplyStep)).toMatchObject({ code: 'places_unknown' });
  });
});

describe('the row of ads_objects', () => {
  it('has every column of the table and no other', () => {
    expect(Object.keys(OBJECT_MEMBERS).sort()).toEqual(
      Object.keys(getTableColumns(adsObjects)).sort(),
    );
  });
});

/** What is wrong with the platforms of one file of the server: a list of them, or a second way to the type. */
function platformProblems({ file, code }: Source): string[] {
  const out: string[] = [];
  // The five we built or all six, as a union or a list. Fewer is a choice among them, not a declaration.
  if (/(?:['"`](?:google|meta|microsoft|tiktok|linkedin|amazon)['"`]\s*[|,]?\s*){5,}/.test(code))
    out.push(`${file}: declares the platforms`);
  if (/\btype\s+AdsPlatform\s*=|\b(?:interface|enum)\s+AdsPlatform\b/.test(code))
    out.push(`${file}: AdsPlatform`);
  if (!file.startsWith(ADVERTISING) || file.startsWith(`${ADVERTISING}transport/`)) return out;
  const taken = [
    ...code.matchAll(/\b(?:import|export)\b[^;'"]*\bAdsPlatform\b[^;'"]*\bfrom\s*['"]([^'"]+)/g),
    ...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)\s*\.\s*AdsPlatform\b/g),
  ];
  for (const [, from] of taken)
    if (from !== '@erp/ads') out.push(`${file}: AdsPlatform from ${from}`);
  // All of a wire file under one name, or handed on: the type is in it without being named.
  if (
    /\b(?:import|export)\s+(?:type\s+)?\*[^;'"]*\bfrom\s*['"][^'"]*\bwire(?:-types)?\.ts/.test(code)
  )
    out.push(`${file}: all of a wire file`);
  return out;
}

describe('one AdsPlatform', () => {
  it('is the same six names in the kernel, both wire files, the text package, the database and the API', () => {
    // The types: `binding.type-cases.ts` does not compile when one differs.
    expect(Object.values(ONE_PLATFORM)).toEqual([true, true, true, true, true]);
    const six = Object.keys(CAPABILITIES).sort();
    expect(six).toHaveLength(6);
    expect([...ADS_PLATFORM_KEYS].sort()).toEqual(six);
    expect([...schemas.advertisingPlatformSchema.options].sort()).toEqual(six);
  });

  it('is declared in the server by the contract file alone, and imported from the kernel', () => {
    const sources = serverSources();
    expect(sources.length).toBeGreaterThan(500);
    const wire = `${ADVERTISING}wire.ts`;
    expect(sources.flatMap(platformProblems)).toEqual([
      `${wire}: declares the platforms`,
      `${wire}: AdsPlatform`,
    ]);
  });

  it.each([
    ['a union', `type Where = 'google' | 'meta' | 'microsoft' | 'tiktok' | 'linkedin' | 'amazon';`],
    [
      'a union over lines',
      `type Where =\n  | 'meta'\n  | 'google'\n  | 'tiktok'\n  | 'linkedin'\n  | 'microsoft';`,
    ],
    ['a list', `const ALL = ["google", "meta", "microsoft", "tiktok", "linkedin"] as const;`],
    ['the name', `export type AdsPlatform = string;`],
    ['the wire file', `import type { AdsPlatform, AdsWire } from '../wire.ts';`],
    [
      'the wire file, over lines',
      `import {\n  type AdsPlatform,\n  type AdsWire,\n} from './wire.ts';`,
    ],
    ['the door', `import type { AdsPlatform as P } from '../transport/wire-types.ts';`],
    ['a re-export', `export type { AdsPlatform } from './wire.ts';`],
    ['an import in a type', `let p: import('./wire.ts').AdsPlatform;`],
    ['a namespace', `import type * as wire from '../wire.ts';\nlet p: wire.AdsPlatform;`],
    ['all handed on', `export type * from './wire.ts';`],
    ['all handed on by the door', `export * from '../transport/wire-types.ts';`],
  ])('finds a planted seventh: %s', (_, code) => {
    expect(platformProblems({ file: `${ADVERTISING}core/planted.ts`, code })).toHaveLength(1);
  });

  it('leaves a choice among them and the kernel alone', () => {
    const code = [
      `import type { AdsPlatform } from '@erp/ads';`,
      `import type { AdsWire } from '../wire.ts';`,
      `const WITH_IDENTITY: AdsPlatform[] = ['meta', 'tiktok', 'linkedin'];`,
    ].join('\n');
    expect(platformProblems({ file: `${ADVERTISING}core/planted.ts`, code })).toEqual([]);
  });
});

describe('the type cases', () => {
  it('stay in src, with their refused lines', () => {
    const path = '../../src/advertising/binding.type-cases.ts';
    const text = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(text.match(/^\s*\/\/ @ts-expect-error/gm)).toHaveLength(9);
  });
});
