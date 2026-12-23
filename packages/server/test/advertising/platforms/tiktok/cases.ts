// The cases of TikTok's binding (TADT2S01): what it must do, in which order, and what it must refuse,
// written before it was built. A later step makes the cases with its id pass and never bends one; it
// takes a case as `tiktokCase('<id>')`, in that literal form (the gate looks for it).
//
// Only the form is checked here, by hand; what the cases say together is checked in `cases.test.ts`.
import { readFileSync } from 'node:fs';
import type { WireErrorClass } from '../../../../../ads-wire-tiktok/src/wire.ts';

export type Json = string | number | boolean | null | readonly Json[] | JsonObject;
export type JsonObject = { readonly [key: string]: Json };

interface Common {
  id: string;
  title: string;
  /** The requirement, or the point of the contract file (`contract 5.4`), that settles it. */
  requirement: string;
  /** The step whose tests run it. */
  step: string;
}

// ---------- order ----------

/** What a step's request comes to. A list gives one for each time it is asked, in that order. */
export type StepAnswer =
  | 'lost'
  | {
      ok: true;
      /** What the answer said, in the words of the wire. */
      keep: Json;
      /** Given this many times, then the next of the list. */
      times?: number;
      /** Given until the video's upload is this old, then the next of the list. */
      untilMinutes?: number;
    }
  | { ok: false; code: string };

/** A look at TikTok after a lost answer (`marker`, `value`), or after a good one (`confirm`). */
export interface ReadBack {
  /** Since the step was sent the last time. */
  minutes: number;
  /** false: the list broke off, so it proves nothing. */
  complete: boolean;
  /** The id the marker found, or what `getObject` said of the object; null: not there. */
  saw: Json;
}

export const OBJECT_KINDS = [
  'campaign',
  'ad_group',
  'ad',
  'video',
  'image',
  'identity',
  'portfolio',
  'lead_form',
] as const;
export type ObjectKind = (typeof OBJECT_KINDS)[number];

export interface ExpectedStep {
  key: string;
  /** The key is a guess at the name `defaultStep` gives; only TADT2S05 may correct it. */
  provisional?: true;
  /** As in `raising.ts`: a wire operation by its name, one of the binding's as `tiktokAds.<name>`. */
  operation: string;
  after: 'repeat' | 'marker' | 'value';
  raises: boolean;
  /** When not 1. */
  cost?: number;
  /** One entry for every id in `objectIds`, in any order. The account is never among them. */
  objects: readonly ObjectKind[];
  /** The platform ids themselves, where the case is about which one is named. */
  ids?: readonly string[];
  /** How often the request leaves in the whole case, when not once. Absent beside `untilMinutes`. */
  sent?: number;
}

export interface OrderCase extends Common {
  /** The `ChangeAction` of the kernel, without the members the case does not turn on. */
  change: { readonly kind: string; readonly [key: string]: Json };
  /**
   * Facts in the words of `ApplyFacts`, and `identityId` of the context. `later` holds the facts of
   * the next run, from the step it names on; `atTikTok` what TikTok holds and the mirror does not say.
   */
  given: JsonObject;
  /** By step key. The last of a list, or a single one, stands for every further time too. */
  answers: Readonly<Record<string, StepAnswer | readonly StepAnswer[]>>;
  /** By step key, in the order of the looks; the last one stands for every further look too. */
  readBack?: Readonly<Record<string, readonly ReadBack[]>>;
  /** Every step of the change, in order, and no other. */
  expect: readonly ExpectedStep[];
  end: 'applied' | 'failed' | 'waiting' | 'in_flight';
  /** Why it failed or waits; null else. */
  code: string | null;
  /** Whether the core gives the campaign a safety change `paused` because of this end. */
  pausesCampaign: boolean;
}

// ---------- attacks ----------

export interface AttackCase extends Common {
  origin: 'managed' | 'connected';
  /** Of the tenant whose code runs: T1, or the one that `given.asks` names. */
  row: { externalId: string; parentExternalId: string | null };
  does: string;
  /** `sendWire`, `sendDiscovery`, `sendManager`, `binding`, or a procedure such as `accounts.identity`. */
  through: string;
  /** The right way beside the wrong ones. */
  control?: true;
  given?: JsonObject;
  /** The finished request. `body` is the text itself: a member can stand in it twice. */
  request?: { method: 'GET' | 'POST'; url: string; body: string | null };
  /** What the caller hands to the door beside it; null: nothing. */
  objects?: { ids: readonly string[]; owned: boolean } | null;
  operation?: string;
  /** When the foreign id stands in TikTok's answer: the wire's code. null: that answer names none. */
  inAnswer?: string | null;
  /** Honest requests before the attack, whose answer is the attack. Not counted in `sent`. */
  asked?: number;
  expect: {
    /** `ok`, or the refusal or code. */
    answer: string;
    /** Requests that leave with the foreign thing in them, or after it was seen. */
    sent: number;
    /** Whether anything of the attack is stored. */
    stored: boolean;
  };
}

// ---------- errors ----------

const CHANGE_ENDS = ['applied', 'failed', 'waiting', 'in_flight', 'none'] as const;
const AGAIN = [
  'next_step',
  'read_back',
  'after_wait',
  'one_minute',
  'next_hour',
  'next_reading',
  'need_ends',
] as const;
const ACCOUNTS = ['active', 'lost_access', 'stopped'] as const;
const HOLDS = ['nothing', 'account', 'account_raises', 'all_raises', 'under_campaign'] as const;
const PORTFOLIO = ['given', 'not_given', 'kept', 'forgotten'] as const;

export interface ErrorExpect {
  /** Of the change the case is about; `none`: there is none. */
  change: (typeof CHANGE_ENDS)[number];
  /** Why it failed, or the reason it waits with; the need behind that is `task`. null else. */
  code: string | null;
  /** When it goes on; null: never, or there is nothing to go on with. */
  again: (typeof AGAIN)[number] | null;
  waitMs?: number;
  account: (typeof ACCOUNTS)[number];
  /**
   * What else does not go out meanwhile. `account`: everything of this account; `account_raises`:
   * everything there but lowering changes; `all_raises`: every raise of the tenant, in all accounts
   * at every platform; `under_campaign`: what would be made under the campaign.
   */
  holds: (typeof HOLDS)[number];
  /** The need or the task that a person sees, or null. */
  task: string | null;
  alarm: string | null;
  /** How often the request of `at` leaves in the whole case when it changes something, else 0. */
  sent: number;
  /** Whether a safety change `paused` is made. */
  pauses: boolean;
  /** Unknown money: the budget the guard gets; null: unknown. */
  dailyMinor?: number | null;
  /** How often `advertising.limit.near` goes out. */
  nearEvents?: number;
  portfolio?: (typeof PORTFOLIO)[number];
  /** What the case counts besides, by name. */
  counts?: Readonly<Record<string, number>>;
}

export interface ErrorCase extends Common {
  /** The operation, named as in `ExpectedStep`, or `manager.<name>`. */
  at: string;
  /** TikTok's code, the wire's, or `ok`, `lost`. */
  answer: string;
  /** null: the answer is no error. */
  class: WireErrorClass | null;
  origin: 'managed' | 'connected';
  given: JsonObject;
  expect: ErrorExpect;
}

// ---------- reading ----------

export const CASE_FILES = {
  order: ['create', 'ad', 'switch', 'change'],
  attacks: ['door', 'identities', 'foreign-ids', 'transfers'],
  errors: ['classes', 'media', 'different', 'approval', 'portfolio', 'leads', 'unknown-money'],
} as const;
export type Folder = keyof typeof CASE_FILES;
interface CaseOf {
  order: OrderCase;
  attacks: AttackCase;
  errors: ErrorCase;
}
export type TiktokCase = OrderCase | AttackCase | ErrorCase;

const STEP_KEY = /^[a-z][a-z0-9_]{0,39}(:[a-z0-9_-]{1,40})?$/;
const STEP_ID = /^TADT2S\d\d[a-z]?$/;
const REQUIREMENT = /^(?:TADS:)?Q41\.\d{4}(?:, \d+)?$|^contract \d(?:\.\d+)?$/;
const CODE = /^[a-z0-9][a-z0-9_]{0,99}$/;
const OPERATION = /^(?:(?:tiktokAds|manager|managedExtras)\.)?[a-z][A-Za-z]+$/;
const THROUGH = /^(?:sendWire|sendDiscovery|sendManager|binding|[a-z]+\.[a-z_]+)$/;
const ACCOUNT_ID = /^\d{19}$/;
const CASE_ID = { order: 'order', attacks: 'attack', errors: 'error' } as const;
const CLASSES: readonly string[] = [
  'auth',
  'permission',
  'rate',
  'quota',
  'policy',
  'billing',
  'invalid',
  'notFound',
  'conflict',
  'transient',
  'unknown',
] satisfies WireErrorClass[];

type Members = Readonly<Record<string, unknown>>;
type Check = (value: unknown) => boolean;

const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText: Check = (value) => typeof value === 'string' && value.trim() !== '';
const isFlag: Check = (value) => typeof value === 'boolean';
const isCount: Check = (value) => Number.isInteger(value) && (value as number) >= 0;
const fits =
  (form: RegExp): Check =>
  (value) =>
    typeof value === 'string' && form.test(value);
const oneOf =
  (words: readonly unknown[]): Check =>
  (value) =>
    words.includes(value);
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check);

/** Holds `value` against its members: those of `must` are there, no other but those of `may` is. */
function members(
  where: string,
  value: unknown,
  must: Readonly<Record<string, Check>>,
  may: Readonly<Record<string, Check>> = {},
): Members {
  if (!isObject(value)) throw new Error(`${where} is no object`);
  for (const [name, check] of Object.entries(must)) {
    if (!Object.hasOwn(value, name)) throw new Error(`${where}: "${name}" is missing`);
    if (!check(value[name])) throw new Error(`${where}: "${name}" has the wrong form`);
  }
  for (const [name, inner] of Object.entries(value)) {
    if (Object.hasOwn(must, name)) continue;
    const check = Object.hasOwn(may, name) ? may[name] : undefined;
    if (check === undefined) throw new Error(`${where}: "${name}" is not known`);
    if (!check(inner)) throw new Error(`${where}: "${name}" has the wrong form`);
  }
  return value;
}

const COMMON = {
  id: isText,
  title: isText,
  requirement: fits(REQUIREMENT),
  step: fits(STEP_ID),
};

function checkAnswer(where: string, answer: unknown): void {
  if (answer === 'lost') return;
  if (!isObject(answer)) throw new Error(`${where}: unknown answer ${JSON.stringify(answer)}`);
  if (answer.ok === true) {
    members(
      where,
      answer,
      { ok: isFlag, keep: (value) => value !== undefined },
      { times: isCount, untilMinutes: isCount },
    );
  } else members(where, answer, { ok: oneOf([false]), code: fits(CODE) });
}

function checkSteps(where: string, steps: readonly unknown[]): Set<string> {
  const keys = new Set<string>();
  for (const [i, value] of steps.entries()) {
    const at = `${where}, step ${i + 1}`;
    const step = members(
      at,
      value,
      {
        key: fits(STEP_KEY),
        operation: fits(OPERATION),
        after: oneOf(['repeat', 'marker', 'value']),
        raises: isFlag,
        objects: listOf(oneOf(OBJECT_KINDS)),
      },
      {
        provisional: oneOf([true]),
        cost: isCount,
        ids: listOf(isText),
        sent: isCount,
      },
    ) as unknown as ExpectedStep;
    if (keys.has(step.key)) throw new Error(`${at}: the key ${step.key} stands twice`);
    keys.add(step.key);
    if (step.ids !== undefined && step.ids.length !== step.objects.length) {
      throw new Error(`${at}: "ids" and "objects" are not of one length`);
    }
    // Nothing follows a raising request but the end day of the next ad group (Q41.1104, 2).
    const next = steps[i + 1];
    const repeats = (key: unknown) => typeof key === 'string' && key.startsWith('end_day:');
    if (step.raises && next !== undefined && !(repeats(step.key) && repeats(Object(next).key))) {
      throw new Error(`${at}: ${step.key} raises and is not the last step`);
    }
  }
  return keys;
}

function checkOrder(where: string, value: unknown): void {
  const found = members(
    where,
    value,
    {
      ...COMMON,
      change: (change) => isObject(change) && isText(change.kind),
      given: isObject,
      answers: isObject,
      expect: Array.isArray,
      end: oneOf(['applied', 'failed', 'waiting', 'in_flight']),
      code: orNull(fits(CODE)),
      pausesCampaign: isFlag,
    },
    { readBack: isObject },
  ) as unknown as OrderCase;
  const keys = checkSteps(where, found.expect);
  for (const [key, answers] of Object.entries(found.answers)) {
    const at = `${where}, the answer to ${key}`;
    if (!keys.has(key)) throw new Error(`${at}: no such step is expected`);
    if (Array.isArray(answers) && answers.length === 0) throw new Error(`${at} is an empty list`);
    for (const answer of [answers].flat()) checkAnswer(at, answer);
  }
  for (const key of keys) {
    if (!Object.hasOwn(found.answers, key)) throw new Error(`${where}: ${key} has no answer`);
  }
  for (const [key, looks] of Object.entries(found.readBack ?? {})) {
    const at = `${where}, the read-back of ${key}`;
    if (!keys.has(key)) throw new Error(`${at}: no such step is expected`);
    if (!Array.isArray(looks)) throw new Error(`${at} is no list`);
    const saw: Check = (value) => value !== undefined;
    for (const look of looks) members(at, look, { minutes: isCount, complete: isFlag, saw });
  }
  if ((found.end === 'failed' || found.end === 'waiting') !== (found.code !== null)) {
    throw new Error(`${where}: a code stands beside "failed" and "waiting", and only there`);
  }
}

function checkAttack(where: string, value: unknown): void {
  const found = members(
    where,
    value,
    {
      ...COMMON,
      origin: oneOf(['managed', 'connected']),
      row: isObject,
      does: isText,
      through: fits(THROUGH),
      expect: isObject,
    },
    {
      control: oneOf([true]),
      given: isObject,
      request: isObject,
      objects: orNull(isObject),
      operation: fits(OPERATION),
      inAnswer: orNull(fits(CODE)),
      asked: isCount,
    },
  ) as unknown as AttackCase;
  members(`${where}, row`, found.row, {
    externalId: fits(ACCOUNT_ID),
    parentExternalId: orNull(fits(ACCOUNT_ID)),
  });
  if (found.request !== undefined) {
    members(`${where}, request`, found.request, {
      method: oneOf(['GET', 'POST']),
      url: fits(/^https:\/\/business-api\.tiktok\.com\//),
      body: orNull(isText),
    });
  }
  if (found.objects) {
    members(`${where}, objects`, found.objects, { ids: listOf(isText), owned: isFlag });
  }
  members(`${where}, expect`, found.expect, {
    answer: fits(CODE),
    sent: isCount,
    stored: isFlag,
  });
  const { answer, sent, stored } = found.expect;
  if (found.control === true) {
    if (sent > 1) throw new Error(`${where}: a control sends one request at most`);
  } else if (sent !== 0 || stored || answer === 'ok') {
    throw new Error(`${where}: an attack is refused, "sent" is 0 and "stored" is false`);
  }
}

function checkError(where: string, value: unknown): void {
  const found = members(where, value, {
    ...COMMON,
    at: fits(OPERATION),
    answer: fits(CODE),
    class: orNull(oneOf(CLASSES)),
    origin: oneOf(['managed', 'connected']),
    given: isObject,
    expect: isObject,
  }) as unknown as ErrorCase;
  members(
    `${where}, expect`,
    found.expect,
    {
      change: oneOf(CHANGE_ENDS),
      code: orNull(fits(CODE)),
      again: orNull(oneOf(AGAIN)),
      account: oneOf(ACCOUNTS),
      holds: oneOf(HOLDS),
      task: orNull(fits(CODE)),
      alarm: orNull(fits(CODE)),
      sent: isCount,
      pauses: isFlag,
    },
    {
      waitMs: isCount,
      dailyMinor: orNull(isCount),
      nearEvents: isCount,
      portfolio: oneOf(PORTFOLIO),
      counts: (counts) => isObject(counts) && Object.values(counts).every(isCount),
    },
  );
}

const CHECKS: Readonly<Record<Folder, (where: string, value: unknown) => void>> = {
  order: checkOrder,
  attacks: checkAttack,
  errors: checkError,
};

/**
 * The cases of one file. `file` is its name for the errors; `ids` are those of the files read before,
 * and gets this one's. Throws for everything that has not the form of the types above.
 */
export function parseCases<F extends Folder>(
  folder: F,
  file: string,
  text: string,
  ids: Set<string> = new Set(),
): CaseOf[F][] {
  let content: unknown;
  try {
    content = JSON.parse(text);
  } catch {
    throw new Error(`${file} is no JSON`);
  }
  const { cases } = members(file, content, {
    requirement: fits(REQUIREMENT),
    note: isText,
    cases: (list) => Array.isArray(list) && list.length > 0,
  }) as { cases: unknown[] };
  for (const [i, value] of cases.entries()) {
    const id = isObject(value) ? value.id : undefined;
    if (typeof id !== 'string' || !new RegExp(`^${CASE_ID[folder]}-\\d{2,3}$`).test(id)) {
      throw new Error(`${file}, case ${i + 1}: "id" is missing or has the wrong form`);
    }
    if (ids.has(id)) throw new Error(`${file}, ${id}: the id stands twice`);
    ids.add(id);
    CHECKS[folder](`${file}, ${id}`, value);
  }
  return cases as CaseOf[F][];
}

function read<F extends Folder>(folder: F): CaseOf[F][] {
  const ids = new Set<string>();
  return CASE_FILES[folder].flatMap((name) => {
    const file = `${folder}/${name}.json`;
    return parseCases(folder, file, readFileSync(new URL(file, import.meta.url), 'utf8'), ids);
  });
}

let order: readonly OrderCase[] | undefined;
let attacks: readonly AttackCase[] | undefined;
let errors: readonly ErrorCase[] | undefined;

export function orderCases(): readonly OrderCase[] {
  order ??= read('order');
  return order;
}
export function attackCases(): readonly AttackCase[] {
  attacks ??= read('attacks');
  return attacks;
}
export function errorCases(): readonly ErrorCase[] {
  errors ??= read('errors');
  return errors;
}

/** The case with this id. Its type follows from the id; throws for one that does not exist. */
export function tiktokCase(id: `order-${string}`): OrderCase;
export function tiktokCase(id: `attack-${string}`): AttackCase;
export function tiktokCase(id: `error-${string}`): ErrorCase;
export function tiktokCase(id: string): TiktokCase;
export function tiktokCase(id: string): TiktokCase {
  const all: readonly TiktokCase[] = [...orderCases(), ...attackCases(), ...errorCases()];
  const found = all.find((one) => one.id === id);
  if (found === undefined) throw new Error(`no case of TikTok has the id "${id}"`);
  return found;
}
