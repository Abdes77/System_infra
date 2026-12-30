// What a person must do for managed advertising accounts (autobuild/specs/TADM/SPEC.md Q41.1260):
// the closed list of codes, and the only way server code puts and ends one.
//
// A task never holds a name, an address, an amount, a token, a platform's message or another
// tenant's id. So nothing is passed through: every param is declared below with a closed form, and
// what is written is built from the values that were checked. A refusal throws before anything is
// written, and its message never repeats a value, because it may be logged.
//
// None of these functions may be called inside a tenant transaction: they write to the platform's
// database, which that transaction could not take back (TADM contract section 4).
import { type AdsTask, type AdsTaskAnswer, type AdsTaskFor, type Json, platformApi } from '@erp/db';
import { instant } from './look-times.ts';
import { DETAIL_MEMBERS, REQUIRED_MEMBERS } from './members.ts';
import { type ManagedPlatform, PLATFORM_RULES } from './rules.ts';
import { managedText } from './text.ts';

/**
 * The form of a param: `id` one of our own uuids; `count` a whole number from 0; `month` as
 * `YYYY-MM`; `codes` one of these; `members` a list of these, at least one, none twice.
 */
export type TaskParamKind =
  | 'id'
  | 'count'
  | 'month'
  | { readonly codes: readonly string[] }
  | { readonly members: readonly string[] };
export type TaskParams = Readonly<Record<string, string | number | readonly string[]>>;

export interface AdsTaskRule {
  for: AdsTaskFor;
  /** Staff may end it. Else it ends only when what it asks for is no longer so. */
  hand: boolean;
  /** What staff may answer; null: just done. Empty: not from the task list. */
  answers: readonly (AdsTaskAnswer | null)[];
  /** The staff procedure that ends it, where the task list may not. */
  endedBy: 'deposits.settle' | 'deposits.writeOff' | null;
  /** What tells two of a tenant's tasks apart: the platform's id of an account, or ours. */
  subject: 'external_id' | 'account_id' | null;
  /**
   * One task for the platform: never of a tenant, and never with one of `TASK_IDS`, because its
   * number is a figure of money that must not be read as one customer's.
   */
  platformOnly: boolean;
  /** Besides `TASK_IDS`. */
  params: Readonly<Record<string, TaskParamKind>>;
  /** Its key in locales/en.json. */
  text: string;
}

/** Our own ids that any task may name, but one that is `platformOnly`. */
export const TASK_IDS = ['accountId', 'depositId', 'changeId', 'chargeId'] as const;

type Rule = Omit<AdsTaskRule, 'text'>;
const rule = (over: Partial<Rule>): Rule => ({
  for: 'staff',
  hand: false,
  answers: [],
  endedBy: null,
  subject: null,
  platformOnly: false,
  params: {},
  ...over,
});
const hand = (answers: Rule['answers'], over: Partial<Rule> = {}): Rule =>
  rule({ hand: true, answers, ...over });

const DECIDE = ['allow', 'refuse'] as const;
const RETRY = ['again', 'give_up'] as const;
const DONE = [null] as const;
const EXTERNAL = { subject: 'external_id' } as const;

const RULES = {
  // For staff, ended by a person (also by the server, when the reason is gone).
  trade_check: hand(DECIDE),
  trade_value: hand(RETRY),
  manager_access: hand(['again']),
  our_mistake: hand(RETRY),
  not_usable: hand(RETRY),
  refused: hand(RETRY),
  account_unclear: hand(RETRY),
  // What a person says here changes how much money counts as paid in, so only the procedure that
  // books it ends the task: "done" in the task list would hide money in doubt.
  deposit_unclear: hand([], { endedBy: 'deposits.settle' }),
  deposit_loss: hand([], { endedBy: 'deposits.writeOff' }),
  money_left: hand(DONE, EXTERNAL),
  // Done while an account waits for its first payment; an answer while a request does (Q41.1220).
  attach_billing: hand([null, ...RETRY]),
  smart_plus: hand(DONE, { subject: 'account_id' }),
  link_tiktok: hand(DONE),
  page_check: hand(DECIDE),
  page_release: hand(DONE),
  account_twice: hand(DONE, EXTERNAL),
  account_unknown: hand(DONE, EXTERNAL),
  close_by_hand: hand(DONE, { ...EXTERNAL, params: { why: { codes: ['spending', 'unread'] } } }),
  // The names of what is not as it was sent, never a value.
  details_changed: hand(DONE, { params: { changed: { members: DETAIL_MEMBERS } } }),
  compare_invoices: hand(DONE),
  // Of one account, so that the next account's is a task of its own; the month is that of the line.
  invoice_mismatch: hand(DONE, { ...EXTERNAL, params: { month: 'month' } }),
  paid_without_money: hand(DONE),
  refund_failed: hand(DONE),
  dispute: hand(DONE),
  fee_missing: hand(DONE),
  deposit_outside: hand(DONE, EXTERNAL),

  // For staff, ended by itself.
  nothing_to_open: rule({}),
  our_address: rule({}),
  // How many requests wait.
  open_by_hand: rule({ params: { waiting: 'count' } }),
  account_gone: rule(EXTERNAL),
  portfolio: rule({}),
  deposit_small: rule({}),
  deposit_stuck: rule({}),
  // What our own Business Center needs for the next day, in whole units of its currency: the one
  // figure of money in a task, of all customers together (Q41.1244).
  center_empty: rule({ platformOnly: true, params: { needUnits: 'count' } }),

  // For the tenant.
  advertiser_data: rule({
    for: 'tenant',
    params: { missing: { members: REQUIRED_MEMBERS } },
  }),
  page_choose: rule({ for: 'tenant' }),
  page_access: rule({ for: 'tenant' }),
  tiktok_link: rule({ for: 'tenant' }),
  verification: rule({ for: 'tenant' }),
  not_possible: rule({ for: 'tenant' }),
  platform_not_possible: rule({ for: 'tenant' }),
} satisfies Record<string, Rule>;

export type ListedTaskCode = keyof typeof RULES;
/** A code of the list, or an alarm of the advertising server. */
export type AdsTaskCode = ListedTaskCode | `alarm_${string}`;

const textKey = (code: string): string => `task.${code}`;

/** Every code but the alarms. */
export const TASKS = Object.freeze(
  Object.fromEntries(
    Object.entries(RULES).map(([code, r]) => [code, Object.freeze({ ...r, text: textKey(code) })]),
  ),
) as Readonly<Record<ListedTaskCode, AdsTaskRule>>;

const ALARM_CODE = /^alarm_(?=.{1,58}$)([a-z]+(?:_[a-z]+)*)$/;
/**
 * Every `alarm_<code>`: the codes are those of the server's alarms, which other tracks add to. None
 * has a digit, so an amount, a phone number or an id cannot pass for one.
 */
export const ALARM_TASK: AdsTaskRule = Object.freeze({ ...hand(DONE), text: textKey('alarm') });

/** The rule of `code`, null when it is not in the list. */
export function taskRule(code: string): AdsTaskRule | null {
  if (Object.hasOwn(TASKS, code)) return TASKS[code as ListedTaskCode];
  return matches(ALARM_CODE, code) ? ALARM_TASK : null;
}

/** Whether staff may end a task of `code` with `answer`; null: done, without an answer. */
export function mayEnd(code: string, answer: AdsTaskAnswer | null): boolean {
  return taskRule(code)?.answers.includes(answer) ?? false;
}

/** What to do and why, for the person whose task it is. */
export function taskText(code: AdsTaskCode): string {
  const alarm = ALARM_CODE.exec(code)?.[1];
  return managedText(ruleOf(code).text, alarm === undefined ? {} : { alarm });
}

export interface TaskAddress {
  /** Null: for the platform alone, or an account whose tenant is gone. */
  tenantId: string | null;
  platform: ManagedPlatform | null;
  code: AdsTaskCode;
  /** Needed where the code has one, refused where it has none. */
  subject?: string;
  /** The decision clock. */
  now: string;
}

/**
 * Asks for a task. When it is open already, its count goes up and `params` replace those it has;
 * null keeps them. Throws, and writes nothing, for a code that is not in the list or a param that
 * is not of its form.
 */
export async function putAdsTask(
  input: TaskAddress & { params: TaskParams | null },
): Promise<void> {
  const at = address(input);
  const params = checkedParams(at.rule, input.params);
  // Nobody would ever see it: a tenant reads its own tasks only.
  if (at.rule.for === 'tenant' && at.tenantId === null) throw refusal(at.code, 'needs a tenant');
  await platformApi().ads_task_put(
    at.platform,
    at.tenantId,
    at.rule.for,
    at.code,
    params,
    at.subject,
    at.now,
  );
}

/**
 * Ends the open task; false when there is none. `how` is what staff answered; null: it ended by
 * itself, or by the procedure that settled it. An answer that `mayEnd` refuses throws.
 */
export async function endAdsTask(
  input: TaskAddress & { how: AdsTaskAnswer | null },
): Promise<boolean> {
  const at = address(input);
  if (input.how !== null && !mayEnd(at.code, input.how)) {
    throw refusal(at.code, 'does not take this answer');
  }
  return platformApi().ads_task_end(
    at.platform,
    at.tenantId,
    at.code,
    input.how,
    at.subject,
    at.now,
  );
}

/** What this tenant itself has to do, the oldest first; never a task for staff. */
export const tenantTasks = (tenantId: string): Promise<AdsTask[]> =>
  platformApi().ads_tasks_of(tenantId);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** All five platforms number their accounts. */
const EXTERNAL_ID = /^[0-9]{1,30}$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

const matches = (form: RegExp, value: unknown): value is string =>
  typeof value === 'string' && form.test(value);
const refusal = (code: string, why: string): TypeError => new TypeError(`task ${code} ${why}`);

function ruleOf(code: string): AdsTaskRule {
  const found = taskRule(code);
  if (found === null) throw new TypeError('not a code of the task list');
  return found;
}

function address({ tenantId, platform, code, subject = '', now }: TaskAddress) {
  const found = ruleOf(code);
  if (tenantId !== null && !matches(UUID, tenantId)) throw refusal(code, 'has a bad tenant id');
  if (found.platformOnly && tenantId !== null) throw refusal(code, 'is never of a tenant');
  if (platform !== null && !Object.hasOwn(PLATFORM_RULES, platform)) {
    throw refusal(code, 'has an unknown platform');
  }
  const fits =
    found.subject === null
      ? subject === ''
      : matches(found.subject === 'external_id' ? EXTERNAL_ID : UUID, subject);
  if (!fits) throw refusal(code, `wants as subject: ${found.subject ?? 'nothing'}`);
  return {
    tenantId,
    platform,
    code,
    subject,
    now: instant(now),
    rule: found,
  };
}

/** The value again, or undefined when it is not of the form. */
function checkedValue(kind: TaskParamKind | undefined, value: unknown): Json | undefined {
  if (kind === undefined) return undefined;
  if (kind === 'id') return matches(UUID, value) ? value : undefined;
  if (kind === 'month') return matches(MONTH, value) ? value : undefined;
  if (kind === 'count') {
    return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : undefined;
  }
  if ('codes' in kind) return kind.codes.find((code) => code === value);
  if (!Array.isArray(value)) return undefined;
  const names = kind.members.filter((name) => value.includes(name));
  return names.length > 0 && names.length === value.length ? names : undefined;
}

function checkedParams(of: AdsTaskRule, params: TaskParams | null): Record<string, Json> | null {
  if (params === null) return null;
  if (typeof params !== 'object' || Array.isArray(params)) {
    throw new TypeError('the params of a task are an object');
  }
  const checked: Record<string, Json> = {};
  for (const [name, value] of Object.entries(params)) {
    const kind =
      !of.platformOnly && (TASK_IDS as readonly string[]).includes(name)
        ? 'id'
        : Object.hasOwn(of.params, name)
          ? of.params[name]
          : undefined;
    const good = checkedValue(kind, value);
    // The name is not repeated either: whoever puts a name there put it in the wrong place.
    if (good === undefined) throw new TypeError(`${of.text}: a param is not one of its forms`);
    checked[name] = good;
  }
  return checked;
}
