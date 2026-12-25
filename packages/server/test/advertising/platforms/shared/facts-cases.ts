// The cases of the facts about money (Q41.2202, Q41.2208), written as data before the code they judge:
// `cases-facts/live-file.json`, what a platform's `live.json` says, and `cases-facts/claim.json`, what
// passes and what waits while such a fact is not confirmed. This file is their form and their reader; it
// holds no rule and imports none. How a change of an account's cap is judged is TADRS02g's: the reader does
// not take one.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import type { ChangeAction } from '../../../../../ads/src/change.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../../src/advertising/transport/platforms.ts';

export const platformWord = z.enum(
  Object.keys(ADS_PLATFORMS) as [BuiltAdsPlatform, ...BuiltAdsPlatform[]],
);
export const instant = z.iso.datetime();
const day = z.iso.date();
const minor = z.number().int().min(0);
const list = <T extends z.ZodType>(item: T) => z.array(item).readonly();

/** What every case has: its name, the sentence of the requirements it stands for, and what must hold. */
export const head = {
  id: z.string().regex(/^[a-z][a-z0-9_]{2,59}$/),
  requirement: z.string().regex(/^Q41\.\d{4}(?:\.\d{1,2})?$/),
  about: z.string().trim().min(1),
};

/**
 * The cases of one file, in its order. Throws one line for each problem: file, case, member. `problemsOf`:
 * what the form alone cannot say.
 */
export function readTable<T extends { id: string }>(
  file: string,
  text: string,
  schema: z.ZodType<T>,
  problemsOf: (one: T) => string[],
): readonly T[] {
  const given: unknown = JSON.parse(text);
  if (!Array.isArray(given) || given.length === 0) throw new Error(`${file}: is no list of cases`);
  const problems: string[] = [];
  const cases: T[] = [];
  for (const [i, raw] of given.entries()) {
    const read = schema.safeParse(raw);
    const named = (raw as { id?: unknown } | null)?.id;
    const id = typeof named === 'string' ? named : `case ${i + 1}`;
    const found = read.success
      ? problemsOf(read.data)
      : read.error.issues.map(({ path, message }) => `${path.join('.') || 'case'}: ${message}`);
    if (cases.some((one) => one.id === id)) found.push('id: is there already');
    problems.push(...found.map((problem) => `${file}: ${id}: ${problem}`));
    if (read.success) cases.push(read.data);
  }
  if (problems.length > 0) throw new Error(problems.join('\n'));
  return cases;
}

// ---------- live-file.json ----------

const liveSchema = z.strictObject({
  ...head,
  /** What stands in `live.json`; it may be anything. */
  file: z.unknown(),
  /** The version the platform's wire speaks now. */
  wireVersion: z.string().min(1),
  /** The process runs in a local environment. */
  local: z.boolean(),
  answer: z.union([
    /** The file is refused, and the error names this member (of a further member its own name; `file`: the
     *  value is no object), never a value that stands in the file. */
    z.strictObject({ refused: z.string().min(1) }),
    z.strictObject({
      /** The binding may be registered in this environment. */
      mayRegister: z.boolean(),
      /** What the file says for this version, whatever the environment: `moneyFactsHold` answers true in a
       *  local one without asking it, and `claim.json` has that case. */
      factsHold: z.boolean(),
    }),
  ]),
});
export type LiveFileCase = z.infer<typeof liveSchema>;

export const parseLiveFileCases = (text: string): readonly LiveFileCase[] =>
  readTable('live-file.json', text, liveSchema, () => []);

// ---------- claim.json ----------

/** What the core says a change does to spending; null: nobody judged it. It is handed in, and no row works it
 *  out. */
export const EFFECTS = ['lowers', 'raises', 'neither', null] as const;
export type Effect = (typeof EFFECTS)[number];

/** A kind whose rows are not here, and the step that writes them. */
export const LEFT_OUT = { set_account_cap: 'TADRS02g' } as const satisfies Partial<
  Record<ChangeAction['kind'], string>
>;
type Kind = Exclude<ChangeAction['kind'], keyof typeof LEFT_OUT>;

const action = <K extends Kind, S extends z.ZodRawShape>(kind: K, shape: S) =>
  z.strictObject({ kind: z.literal(kind), ...shape });
/**
 * The members of the kernel's `ChangeAction` that say how much and how long. What it names is the campaign of
 * the row, 100.00 a day; what a create makes is made there, always paused.
 */
const actionSchema = z.discriminatedUnion('kind', [
  action('create_campaign', { dailyMinor: minor, endDay: day }),
  action('create_ad_group', { endDay: day }),
  action('create_ad', {}),
  action('create_lead_form', {}),
  action('create_keywords', {}),
  action('add_negative_keywords', {}),
  action('set_status', { status: z.enum(['active', 'paused', 'removed']) }),
  action('set_budget', { fromMinor: minor, toMinor: minor }),
  action('set_end_day', { fromDay: day, toDay: day }),
  action('set_bid', {}),
]);
export type CaseAction = z.infer<typeof actionSchema>;

/** `waits`: the change's state is `waiting` with this reason, and it is asked again at `nextAt`. */
const claimAnswer = z.union([
  z.literal('passes'),
  z.strictObject({ waits: z.literal('account'), nextAt: instant }),
]);
const what = <W extends string, S extends z.ZodRawShape>(name: W, shape: S) =>
  z.strictObject({ ...head, what: z.literal(name), at: instant, ...shape });

const claimSchema = z.discriminatedUnion('what', [
  /** One change while a fact about money of its platform is not confirmed. The guard, the funds and the stops
   *  have let it through already. */
  what('change', {
    /** The rows of one change have one word here, and one action. */
    change: z.string().regex(/^[a-z][a-z_]+$/),
    action: actionSchema,
    /** The end day of each ad group of the campaign. */
    adGroups: list(day).refine((all) => all.length > 0, 'names none'),
    effect: z.enum(['lowers', 'raises', 'neither']).nullable(),
    answer: claimAnswer,
  }),
  /** The start of a campaign at `platform`, which raises, by what is known of the facts. */
  what('facts', {
    platform: platformWord,
    /** The process runs in a local environment. */
    local: z.boolean(),
    /** The platforms with a binding. */
    registered: list(platformWord),
    /** The platforms with a money point that is not confirmed for the wire's version. */
    open: list(platformWord),
    answer: claimAnswer,
  }),
  /** What must stop campaigns at a platform with an open fact, through its own entry point. */
  what('stopping', {
    by: z.enum(['watchdog', 'stop_switch', 'end_plan']),
    /** So many campaigns of ours run there. */
    running: z.number().int().min(1),
    /** So many of them read back paused, with the facts open all the time. */
    paused: z.number().int().min(1),
  }),
  /** Money between us and the balance of an account at TikTok. */
  what('deposit', {
    direction: z.enum(['in', 'back']),
    /** `new`: not claimed yet. `answer_lost`: it left before, and nobody knows what became of it; the
     *  platform has it. */
    state: z.enum(['new', 'answer_lost']),
    open: list(platformWord),
    /** `looked_up`: we ask the platform what became of it, and find it. */
    answer: z.union([z.enum(['passes', 'looked_up']), z.strictObject({ askedAgainAt: instant })]),
    /** How many requests that move money leave now. */
    moved: z.number().int().min(0),
  }),
  /** The alerts for staff that are open. */
  what('alerts', {
    registered: list(platformWord),
    open: list(platformWord),
    /** So many changes wait at the first platform of `open`, each of another tenant. */
    waiting: z.number().int().min(0),
    alerts: list(
      z.strictObject({
        rule: z.literal('ads_money_unconfirmed'),
        level: z.literal('critical'),
        platform: platformWord,
      }),
    ),
  }),
]);
export type ClaimCase = z.infer<typeof claimSchema>;
export type ChangeCase = Extract<ClaimCase, { what: 'change' }>;

export function parseClaimCases(text: string): readonly ClaimCase[] {
  const actions = new Map<string, string>();
  return readTable('claim.json', text, claimSchema, (one) => {
    if (one.what !== 'change') return [];
    const same = JSON.stringify([one.at, one.action, one.adGroups]);
    const first = actions.get(one.change) ?? same;
    actions.set(one.change, first);
    return first === same ? [] : [`change: ${one.change} was another change before`];
  });
}

const textOf = (name: string) =>
  readFileSync(new URL(`./cases-facts/${name}`, import.meta.url), 'utf8');
export const liveFileCases = (): readonly LiveFileCase[] =>
  parseLiveFileCases(textOf('live-file.json'));
export const claimCases = (): readonly ClaimCase[] => parseClaimCases(textOf('claim.json'));
