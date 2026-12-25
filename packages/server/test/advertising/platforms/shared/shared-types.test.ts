// @vitest-environment node
// The types all bindings share. The first half is judged by the compiler: a toy speaker and its kit, the
// operations of the five wires and the platform-neutral JSON of `@erp/db` have to fit. The second half
// judges the list of what raises the spending.
import type { Json as DbJson } from '@erp/db';
import { describe, expect, it } from 'vitest';
import type { WireOperations as Google } from '../../../../../ads-wire-google/src/wire.ts';
import type { WireOperations as LinkedIn } from '../../../../../ads-wire-linkedin/src/wire.ts';
import type { WireOperations as Meta, WireManager } from '../../../../../ads-wire-meta/src/wire.ts';
import type { WireOperations as Microsoft } from '../../../../../ads-wire-microsoft/src/wire.ts';
import type { WireOperations as TikTok } from '../../../../../ads-wire-tiktok/src/wire.ts';
import type { CountrySpend, DaySpend } from '../../../../src/advertising/platforms/by-country.ts';
import {
  type RaisingList,
  raisingProblems,
  raisingWord,
} from '../../../../src/advertising/platforms/raising-list.ts';
import type { AnyOperation, PlantedFault, SpeakerKit } from './kit.ts';
import { withContractNames } from './names.ts';
import {
  type AccountFacts,
  type Heard,
  type Json,
  OBJECT_KINDS,
  type ObjectKind,
  type SayResult,
  type Speaker,
  type SpeakerLook,
} from './speaker.ts';

const toySpeaker = (look: SpeakerLook): Speaker => ({
  platform: 'tiktok',
  hear({ url }, { asPage }): Heard {
    const id = new URL(url).searchParams.get('id') ?? '';
    const accountId = look.owner(id)?.accountId ?? null;
    return {
      operation: 'getObject',
      accountId,
      managerId: null,
      asPage,
      objectIds: [id],
      input: { id },
    };
  },
  say: (_, result) => ({
    status: result.ok ? 200 : 400,
    headers: {},
    body: new TextEncoder().encode(JSON.stringify(result.ok ? result.value : result.code)),
  }),
});

const getObject: AnyOperation = {
  effect: 'read',
  build: (_, input) => ({
    method: 'GET',
    url: `https://ads.example.com/objects?id=${(input as { id: string }).id}`,
    headers: {},
    secrets: [],
  }),
  parse: (_, __, { body }) => ({ ok: true, value: JSON.parse(new TextDecoder().decode(body)) }),
};

const deaf: PlantedFault = {
  name: 'hears_no_object',
  at: 'speaker',
  kpis: ['KAD26'],
  plant: (from) => ({
    kit: {
      ...from,
      makeSpeaker(look, traits) {
        const speaker = from.makeSpeaker(look, traits);
        return {
          ...speaker,
          hear: (request, at) => ({ ...speaker.hear(request, at), objectIds: [] }),
        };
      },
    },
  }),
};

const kit: SpeakerKit = {
  platform: 'tiktok',
  makeSpeaker: toySpeaker,
  traits: ['repeatCountsTwice'],
  operations: new Map([['getObject', getObject]]),
  sameRequest: {},
  faults: [deaf],
};

const facts: AccountFacts = {
  accountId: 'a1',
  currency: 'EUR',
  digits: 2,
  timeZone: 'Europe/Berlin',
};
const look: SpeakerLook = {
  account: (id) => (id === 'a1' ? facts : null),
  owner: (id) => (id === 'c1' ? facts : null),
  pageOf: () => null,
  ours: () => true,
  now: () => '2027-01-01T00:00:00Z',
};
const context = { ...facts, managerId: null, currencyDigits: 2, identityId: null, now: look.now() };

describe('a toy speaker and its kit', () => {
  const hears = ({ makeSpeaker, operations }: SpeakerKit) => {
    const request = operations.get('getObject')?.build(context, { id: 'c1' });
    if (!request) throw new Error('the toy lost its operation');
    return makeSpeaker(look, {}).hear(request, { asPage: null, now: look.now() });
  };

  it('hears a request and answers it', () => {
    const heard = hears(kit);
    expect(heard).toMatchObject({ accountId: 'a1', objectIds: ['c1'], input: { id: 'c1' } });
    const response = kit.makeSpeaker(look, {}).say(heard, { ok: true, value: [1], received: 1 });
    expect(getObject.parse(context, { id: 'c1' }, response)).toEqual({ ok: true, value: [1] });
  });

  it('carries a planted fault, and stays whole itself', () => {
    expect(hears(deaf.plant(kit).kit).objectIds).toEqual([]);
    expect(hears(kit).objectIds).toEqual(['c1']);
  });
});

type OperationOf<T> = Exclude<T[keyof T], undefined>;
/** A union of all: in an intersection one wire that fits would hide another that does not. */
type OfAWire =
  | OperationOf<Google>
  | OperationOf<LinkedIn>
  | OperationOf<Meta>
  | OperationOf<Microsoft>
  | OperationOf<TikTok>
  | OperationOf<WireManager>;

it('what others have fits the types without a cast', () => {
  // The compiler is the judge (`tsc` over this folder); at run time these are only values.
  const ofAWire = (operation: OfAWire): AnyOperation => operation;
  const ofTheDatabase = (value: DbJson): Json => value;
  const { say } = toySpeaker(look);
  const older = {
    platform: 'meta' as const,
    hear: (_: { url: string }, at: { asPage: string | null }) => ({
      ...{ operation: 'getObject', accountId: null, managerId: null, objectIds: [] },
      ...{ asPage: at.asPage, input: ofTheDatabase({ ids: ['1'] }) },
    }),
    say: (heard: Heard, result: { ok: true; value: DbJson } | { ok: false; code: string }) =>
      say(heard, result),
  } satisfies Speaker;
  const rows: CountrySpend[] = [{ country: null, day: '2027-01-01', spendMinor: 5, known: false }];
  const day: DaySpend = { day: '2027-01-01', countries: [], unassignedMinor: 5, differs: false };
  // @ts-expect-error Amazon is not built, so it has no kit.
  const amazon: SpeakerKit['platform'] = 'amazon';
  // @ts-expect-error A date is not JSON.
  const date: Json = new Date(0);
  // @ts-expect-error Four words, no fifth.
  const list: RaisingList = { setBid: { is: 'harmless', why: 'x' } };
  expect([ofAWire, older, rows, day, amazon, date, list]).toHaveLength(7);
});

describe('the members a binding may lack', () => {
  const full: SpeakerLook = {
    ...look,
    account: () => ({ ...facts, spentMinor: 120 }),
    isVideo: (adId) => adId === 'ad1',
    clientPages: () => ({ granted: ['p1'], asked: [] }),
  };
  const speaker: Speaker = {
    ...toySpeaker(full),
    hear: (request, at) => ({
      ...toySpeaker(full).hear(request, at),
      objectIds: ['c1', 'p1'],
      objectKinds: ['campaign', 'identity'],
    }),
  };

  it('are used by a speaker and a look that have them', () => {
    const request = { method: 'GET' as const, url: 'https://ads.example.com/?id=c1' };
    const heard = speaker.hear(
      { ...request, headers: {}, secrets: [] },
      { asPage: null, now: look.now() },
    );
    const failed: SayResult[] = [
      { ok: false, code: '17', retryAfterMs: 60_000, field: 'daily_budget' },
      { ok: false, code: '17', retryAfterMs: null },
      { ok: false, code: '17' },
    ];
    expect(heard.objectKinds).toHaveLength(heard.objectIds.length);
    expect(failed.map((result) => speaker.say(heard, result).status)).toEqual([400, 400, 400]);
    expect(full.account('a1')?.spentMinor).toBe(120);
    expect(full.isVideo?.('ad1')).toBe(true);
    expect(full.clientPages?.('m1')?.granted).toEqual(['p1']);
  });

  it('take no other words', () => {
    // @ts-expect-error No such kind.
    const kind: ObjectKind = 'audience';
    // @ts-expect-error A wait is a number.
    const wait: SayResult = { ok: false, code: '17', retryAfterMs: '60' };
    // @ts-expect-error A field that is blamed is a text; none is left out.
    const field: SayResult = { ok: false, code: '17', field: null };
    expect([kind, wait, field]).toHaveLength(3);
  });

  it('names 19 kinds, each once', () => {
    expect(OBJECT_KINDS).toEqual([
      'campaign',
      'ad_group',
      'ad',
      'keyword',
      'lead_form',
      'conversion',
      'identity',
      'place',
      'target',
      'image',
      'video',
      'dataset',
      'lead',
      'report',
      'task',
      'billing_setup',
      'account_budget',
      'extension',
      'call_to_action',
    ]);
    expect(new Set(OBJECT_KINDS).size).toBe(19);
  });
});

describe('withContractNames', () => {
  const answer = { status: 200, headers: {}, body: new Uint8Array() };
  const request = { method: 'GET' as const, url: 'https://ads.example.com/', headers: {} };
  const asked = [
    { ...request, secrets: [] },
    { asPage: null, now: look.now() },
  ] as const;
  const NAMES = { readState: 'linkedinAds.readState', setRun: 'linkedinAds.setRun' };

  /** Hears `name` and notes under which names it is asked to refuse and to say. */
  const bareSpeaker = (name: string) => {
    const seen: string[] = [];
    const speaker = {
      platform: 'linkedin' as const,
      prefix: 'own',
      hear: (): Heard => ({
        ...{ operation: name, accountId: 'a1', managerId: null, asPage: null },
        ...{ objectIds: [], input: {} },
      }),
      refusalOf(heard: Heard): string {
        seen.push(heard.operation);
        return `${this.prefix}:${heard.operation}`;
      },
      say(heard: Heard) {
        seen.push(heard.operation);
        return answer;
      },
      counted(): ReadonlyMap<string, number> {
        return new Map([[this.prefix, 1]]);
      },
    } satisfies Speaker & { prefix: string };
    return { speaker, seen };
  };

  it('hears, refuses and says under the full name, and the speaker sees its own', () => {
    const { speaker, seen } = bareSpeaker('readState');
    const members = { ...speaker };
    const wrapped = withContractNames(speaker, NAMES);
    const heard = wrapped.hear(...asked);
    expect(heard.operation).toBe('linkedinAds.readState');
    expect(wrapped.refusalOf?.(heard)).toBe('own:readState');
    expect(wrapped.say(heard, { ok: true, value: null })).toBe(answer);
    expect(seen).toEqual(['readState', 'readState']);
    expect(heard.operation).toBe('linkedinAds.readState');
    expect(wrapped.counted?.()).toEqual(new Map([['own', 1]]));
    expect(wrapped.platform).toBe('linkedin');
    expect(speaker).toEqual(members);
    expect(speaker.hear().operation).toBe('readState');
  });

  it.each(['getObject', 'manager.createAccount', 'constructor'])(
    'passes %s, which is not in the table',
    (name) => {
      const { speaker, seen } = bareSpeaker(name);
      const wrapped = withContractNames(speaker, NAMES);
      const heard = wrapped.hear(...asked);
      wrapped.say(heard, { ok: true, value: null });
      expect([heard.operation, ...seen]).toEqual([name, name]);
    },
  );

  it('adds no member the speaker lacks', () => {
    const { hear, say, platform } = toySpeaker(look);
    const wrapped = withContractNames({ hear, say, platform }, NAMES);
    expect(Object.keys(wrapped).sort()).toEqual(['hear', 'platform', 'say']);
  });

  it.each(['readState', 'getObject'])(
    'gives the speaker the very object it heard %s as, so notes kept by it are found',
    (name) => {
      const notes = new WeakMap<Heard, string>();
      const noteOf = (heard: Heard) => {
        const note = notes.get(heard);
        if (note === undefined) throw new Error('not heard here');
        return note;
      };
      const { speaker } = bareSpeaker(name);
      // The second name is taken by an operation the speaker hears without the table.
      const wrapped = withContractNames(
        {
          platform: 'tiktok',
          hear() {
            const heard = speaker.hear();
            notes.set(heard, `note of ${name}`);
            return heard;
          },
          refusalOf: noteOf,
          say: (heard) => ({ ...answer, headers: { note: noteOf(heard), as: heard.operation } }),
        },
        { ...NAMES, other: 'getObject' },
      );
      const heard = wrapped.hear(...asked);
      expect(wrapped.refusalOf?.(heard)).toBe(`note of ${name}`);
      expect(wrapped.say(heard, { ok: true, value: null }).headers).toEqual({
        note: `note of ${name}`,
        as: name,
      });
    },
  );

  it('gives back the own name also for a copy of what was heard', () => {
    const { speaker, seen } = bareSpeaker('readState');
    const wrapped = withContractNames(speaker, NAMES);
    wrapped.say({ ...wrapped.hear(...asked) }, { ok: true, value: null });
    expect(seen).toEqual(['readState']);
  });

  it('throws for two bare names with one contract name', () => {
    const twice = { readState: 'linkedinAds.readState', state: 'linkedinAds.readState' };
    expect(() => withContractNames(bareSpeaker('readState').speaker, twice)).toThrow(
      'readState and state are both linkedinAds.readState',
    );
  });
});

const LIST: RaisingList = {
  getObject: { is: 'read', why: 'It asks.' },
  setStatus: { is: 'raises', why: 'It can start.' },
  'setStatus:paused': { is: 'lowers', why: 'It stops.' },
};
const OPERATIONS = new Map<string, 'read' | 'change'>([
  ['getObject', 'read'],
  ['setStatus', 'change'],
]);

describe('raisingWord', () => {
  it('takes the entry of the value, else that of the name', () => {
    expect(raisingWord(LIST, 'setStatus', 'paused')).toBe('lowers');
    expect(raisingWord(LIST, 'setStatus', 'active')).toBe('raises');
    expect(raisingWord(LIST, 'setStatus')).toBe('raises');
    expect(raisingWord(LIST, 'getObject')).toBe('read');
  });

  it('is null for what is missing, also under a name every object has', () => {
    for (const name of ['setBudget', 'constructor', '__proto__', '']) {
      expect(raisingWord(LIST, name)).toBeNull();
      expect(raisingWord(LIST, name, 'paused')).toBeNull();
    }
    const { 'setStatus:paused': only } = LIST;
    if (!only) throw new Error('the list lost its entry');
    expect(raisingWord({ 'setStatus:paused': only }, 'setStatus', 'active')).toBeNull();
  });
});

describe('raisingProblems', () => {
  const without = (key: string) =>
    Object.fromEntries(Object.entries(LIST).filter(([name]) => name !== key));

  it('finds nothing in a whole list', () => {
    expect(raisingProblems(LIST, OPERATIONS)).toEqual([]);
  });

  it.each<[string, RaisingList, string]>([
    ['an operation is missing', without('getObject'), 'getObject is missing.'],
    [
      'an entry is for none',
      { ...LIST, setBid: { is: 'setup', why: 'x' } },
      'setBid is no operation.',
    ],
    [
      'an entry for a value is for none',
      { ...LIST, 'setBid:low': { is: 'setup', why: 'x' } },
      'setBid:low is no operation.',
    ],
    [
      'a change is called read',
      { ...LIST, setStatus: { is: 'read', why: 'x' } },
      'setStatus is a change, not "read".',
    ],
    [
      'one value of a change is called read',
      { ...LIST, 'setStatus:paused': { is: 'read', why: 'x' } },
      'setStatus:paused is a change, not "read".',
    ],
    [
      'a read has another word',
      { ...LIST, getObject: { is: 'setup', why: 'x' } },
      'getObject only reads, it is not "setup".',
    ],
    [
      'a reason is blank',
      { ...LIST, getObject: { is: 'read', why: ' ' } },
      'getObject has no reason.',
    ],
    [
      'a value stands without its name',
      without('setStatus'),
      'setStatus has an entry for a value and none for its name.',
    ],
  ])('says in one sentence that %s', (_, list, sentence) => {
    expect(raisingProblems(list, OPERATIONS)).toEqual([sentence]);
  });
});
