// What staff are told about managed advertising (TADM contract section 7, `views`): one pure function
// `<shape>Of(facts)` for each schema of api-contract-admin/src/advertising/managed.ts. It takes typed
// facts, knows no database and reads no clock. Here: tasks, settings and the pause of an account.
//
// The facts come from several rows, and a row of another tenant among them would show one customer
// what is another's: that throws. What a row holds in the wrong form is left out, never handed on,
// and an error repeats no value, because it may be logged.
import {
  ALARM_KIND,
  PAUSE_CAUSES,
  PAUSE_ENDS,
  type REFUSALS,
  type SettingsView,
  settingsViewSchema,
  type TaskAbout,
  type TaskList,
  type TaskRow,
} from '@erp/api-contract-admin';
import type { AdsTaskAnswer, AdsTaskFor, Json } from '@erp/db';
import {
  type AdsTaskCode,
  currencyDigits,
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  managedText,
  platformLink,
  REQUIRED_MEMBERS,
  type SettingKey,
  settingOf,
  TASKS,
  taskRule,
  taskText,
  trades,
} from '@erp/server';

export type Refusal = (typeof REFUSALS)[number];
/** A member of staff, or a tenant. */
export interface Named {
  id: string;
  name: string;
}
/** These two alone: a row of staff has an address too. */
const named = (one: Named | null | undefined): Named | null =>
  one ? { id: one.id, name: one.name } : null;

/** The three members of whatever may be tried; `whyNot` null: it may. */
export const actOf = (whyNot: Refusal | null) => ({
  mayAct: whyNot === null,
  whyNot,
  whyNotText: whyNot === null ? null : managedText(`refusal.${whyNot}`),
});

/** Both members of a currency; both null while it is not known. */
export const currencyOf = (currency: string | null) => ({
  currency,
  currencyDigits: currency === null ? null : currencyDigits(currency),
});

export const spendingRefusedOf = (code: Refusal | null): SettingsView['spendingRefused'] =>
  code === null ? null : { code, codeText: managedText(`refusal.${code}`) };

const listed = <T extends string>(list: readonly T[], value: unknown): T | null =>
  list.find((one) => one === value) ?? null;

// ---------- the pause ----------

/** What ends these, whoever says otherwise. */
const ENDED_BY: Readonly<Record<string, (typeof PAUSE_ENDS)[number]>> = {
  funds: 'money_received',
  unpaid: 'tenant',
};

/** A cause nobody knows is `unknown`, never "running". */
export function pauseOf(stop: { cause: string; since: string; endsWhen: string | null }) {
  const cause = listed(PAUSE_CAUSES, stop.cause) ?? 'unknown';
  const endsWhen = ENDED_BY[cause] ?? listed(PAUSE_ENDS, stop.endsWhen) ?? 'unknown';
  return {
    cause,
    causeText: managedText(`pause.${cause}`),
    since: stop.since,
    endsWhen,
    endsWhenText: managedText(`pause_ends.${endsWhen}`),
  };
}

// ---------- tasks ----------

export interface TaskFacts {
  /** The row of `platform.ads_tasks`. */
  task: {
    id: string;
    tenantId: string | null;
    platform: ManagedPlatform | null;
    for: AdsTaskFor;
    code: string;
    params: Readonly<Record<string, Json>>;
    subject: string;
    state: 'open' | 'done';
    count: number;
    openedAt: string;
    lastAt: string;
    doneAt: string | null;
    answer: AdsTaskAnswer | null;
    note: string | null;
  };
  /** The customer of the task; null: it has none. */
  tenant: Named | null;
  /** Who ended it; null: nobody, or it ended by itself. */
  doneBy: Named | null;
  /** False: nobody looked for `request` and `about`, or the customer's data could not be read. */
  requestRead: boolean;
  /** The customer's request at the task's platform; null: there is none. */
  request: {
    tenantId: string;
    platform: ManagedPlatform;
    accountId: string;
    externalId: string | null;
    /** The name of the account with its marker; null: not known yet. */
    nameToType: string | null;
  } | null;
  /** For a check, and for the trade without a number: as it stands now; null: none is named. */
  about: (TaskAbout & { tenantId: string }) | null;
  /** The setting of that name, for the need of our own center. */
  centerCurrency: string | null;
  /** The caller has `advertising.manage`. */
  mayManage: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (value: unknown): string | null =>
  typeof value === 'string' && UUID.test(value) ? value : null;
const whole = (value: unknown): number | null =>
  Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;

/** What a task is about, where the customer's data says it. */
const ABOUT: Readonly<Record<string, TaskAbout['kind']>> = {
  trade_check: 'trade',
  trade_value: 'trade',
  page_check: 'page',
};
export const aboutKindOf = (code: string): TaskAbout['kind'] | null =>
  Object.hasOwn(ABOUT, code) ? (ABOUT[code] ?? null) : null;
/** Without what it is about there is nothing to say yes or no to. */
const isCheck = (code: string): boolean => code === 'trade_check' || code === 'page_check';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ENDED_ELSEWHERE = {
  'deposits.settle': 'settle_deposit',
  'deposits.writeOff': 'write_off',
} as const satisfies Record<string, Refusal>;

export function taskRowOf(facts: TaskFacts): TaskRow {
  const { task, tenant, request, centerCurrency } = facts;
  if ((tenant?.id ?? null) !== task.tenantId) throw new TypeError('not the tenant of the task');
  if (request && (request.tenantId !== task.tenantId || request.platform !== task.platform)) {
    throw new TypeError('the request is not of the task');
  }
  if (facts.about && facts.about.tenantId !== task.tenantId) {
    throw new TypeError('what is checked is not of the task');
  }

  const rule = taskRule(task.code);
  const kind = aboutKindOf(task.code);
  const about =
    kind !== null && facts.about?.kind === kind
      ? { kind, id: facts.about.id, label: facts.about.label }
      : null;
  const whyNot = ((): Refusal | null => {
    if (task.state === 'done') return 'done';
    if (rule === null) return 'unknown_task';
    if (task.for === 'tenant') return 'for_customer';
    if (!rule.hand) return 'ends_by_itself';
    if (rule.endedBy !== null) return ENDED_ELSEWHERE[rule.endedBy];
    if (isCheck(task.code) && about === null) {
      return facts.requestRead ? 'nothing_to_check' : 'not_read';
    }
    return facts.mayManage ? null : 'no_right';
  })();

  const param = (name: string): Json | undefined =>
    Object.hasOwn(task.params, name) ? task.params[name] : undefined;
  const missing = param('missing');
  const month = task.code === 'invoice_mismatch' ? param('month') : null;
  const why = task.code === 'close_by_hand' ? listed(['spending', 'unread'], param('why')) : null;
  // The one figure of money in a task is in whole units, of the center's currency.
  const units = task.code === 'center_empty' ? whole(param('needUnits')) : null;
  const need =
    units === null || centerCurrency === null
      ? null
      : whole(units * 10 ** currencyDigits(centerCurrency));

  return {
    id: task.id,
    tenantId: task.tenantId,
    tenantName: tenant?.name ?? null,
    platform: task.platform,
    platformName: task.platform && managedText(`platform.${task.platform}`),
    ...accountOf(facts),
    for: task.for,
    forText: managedText(`who.${task.for}`),
    code: task.code,
    codeText:
      rule === null ? managedText('refusal.unknown_task') : taskText(task.code as AdsTaskCode),
    state: task.state,
    stateText: managedText(`task_state.${task.state}`),
    count: task.count,
    openedAt: task.openedAt,
    lastAt: task.lastAt,
    link: platformLink(task.code, task.platform)?.url ?? null,
    about,
    missing: REQUIRED_MEMBERS.filter(
      (member) => Array.isArray(missing) && missing.includes(member),
    ).map((member) => ({ member, label: managedText(`member.${member}`) })),
    why,
    whyText: why && managedText(`close_by_hand.${why}`),
    month: typeof month === 'string' && MONTH.test(month) ? month : null,
    waiting: task.code === 'open_by_hand' ? whole(param('waiting')) : null,
    needMinor: need,
    ...currencyOf(need === null ? null : centerCurrency),
    depositId: uuid(param('depositId')),
    chargeId: uuid(param('chargeId')),
    changeId: uuid(param('changeId')),
    answers: (rule?.answers ?? []).map((answer) => ({ answer, text: answerText(answer) })),
    ...actOf(whyNot),
    doneAt: task.doneAt,
    doneBy: named(facts.doneBy),
    answer: task.answer,
    answerText: task.answer && answerText(task.answer),
    note: task.note,
  };
}

/** Every kind of task by its short name; all alarms are one. */
export const taskKindsOf = (): TaskList['kinds'] => [
  ...Object.entries(TASKS).map(([code, rule]) => ({
    code,
    name: managedText(`task_name.${code}`),
    for: rule.for,
  })),
  { code: ALARM_KIND, name: managedText('task_name.alarm'), for: 'staff' },
];

const answerText = (answer: AdsTaskAnswer | null) => managedText(`answer.${answer ?? 'done'}`);

/** Of the money at one account, which may be one before that of the request. */
const OF_ONE_ACCOUNT: readonly string[] = [
  'deposit_unclear',
  'deposit_loss',
  'deposit_small',
  'deposit_stuck',
  'portfolio',
];

/**
 * The account of the task, and the name to type for it. A customer can have several accounts at a
 * platform, so what the request says is taken only where the task names no other one; and a task of
 * the money at one account has to name it, or staff would look for a transfer in the wrong one.
 */
function accountOf({ task, request }: TaskFacts) {
  const subject = taskRule(task.code)?.subject ?? null;
  const external =
    subject === 'external_id' && /^[0-9]{1,30}$/.test(task.subject) ? task.subject : null;
  const ours = uuid(subject === 'account_id' ? task.subject : task.params.accountId);
  // One that is named in the wrong form is another one, as far as anybody can tell.
  const unreadable =
    ((subject !== null || OF_ONE_ACCOUNT.includes(task.code)) &&
      external === null &&
      ours === null) ||
    (ours === null && task.params.accountId !== undefined);
  const same =
    request !== null &&
    !unreadable &&
    (external === null || external === request.externalId) &&
    (ours === null || ours === request.accountId);
  return {
    accountId: ours ?? (same ? request.accountId : null),
    externalId: external ?? (same ? request.externalId : null),
    nameToType: same ? request.nameToType : null,
  };
}

// ---------- settings ----------

/** A row of `platform.ads_managed_settings`. */
export interface StoredSetting {
  value: Json;
  version: number;
  /** Null: a job wrote it. */
  setBy: Named | null;
  /** The table keeps no instant; the audit rows of staff do. */
  setAt: string | null;
}

export interface SettingsFacts {
  /** Every key that is stored; `tiktokTradeList` is written by a job alone. */
  stored: Readonly<Partial<Record<SettingKey | 'tiktokTradeList', StoredSetting>>>;
  /** Per platform as `ads_slot_take` counts them: used up, taken in the last 7 days, waiting. */
  places: Readonly<Record<ManagedPlatform, { used: number; thisWeek: number; waiting: number }>>;
  /** What the gate of managed spending answers. */
  spendingRefused: Refusal | null;
  /** The caller has these. */
  mayManage: boolean;
  mayMoney: boolean;
}

/** A change of these wants `advertising.money` (Q41.1266): they let money move or accounts be made. */
export const MONEY_SETTINGS: readonly SettingKey[] = ['deposits', 'slots'];

/** TikTok's list as the job stored it, or null when it is not of its form. */
function tradeListOf(stored: Json | undefined): SettingsView['tiktokTradeList'] {
  const list = settingsViewSchema.shape.tiktokTradeList.safeParse(stored ?? null);
  return list.success ? list.data : null;
}

/** Without the trades that have none. */
const numbersOf = (numbers: Partial<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(numbers).flatMap(([trade, number]) => (number ? [[trade, number]] : [])),
  );

export function settingsViewOf(facts: SettingsFacts): SettingsView {
  const { stored } = facts;
  const setting = <K extends SettingKey>(key: K) => {
    const row = stored[key];
    const { value, valid } = settingOf(key, row?.value ?? null);
    const state = row === undefined ? 'unset' : valid ? 'set' : 'unreadable';
    const needs = MONEY_SETTINGS.includes(key) ? 'advertising.money' : 'advertising.manage';
    const may = needs === 'advertising.money' ? facts.mayMoney : facts.mayManage;
    return {
      label: managedText(`setting.${key}`),
      value,
      default: settingOf(key, null).value,
      state,
      stateText: managedText(`setting_state.${state}`),
      version: row?.version ?? 0,
      setBy: named(row?.setBy),
      setAt: row?.setAt ?? null,
      needs,
      ...actOf(may ? null : 'no_right'),
    } as const;
  };
  const slots = setting('slots');
  const numbers = setting('tiktokTrades');

  return {
    spendingRefused: spendingRefusedOf(facts.spendingRefused),
    settings: {
      opening: setting('opening'),
      slots,
      deposits: setting('deposits'),
      heldTrades: setting('heldTrades'),
      tiktokTrades: {
        ...numbers,
        value: numbers.value && numbersOf(numbers.value),
        default: null,
      },
      ourAddress: setting('ourAddress'),
      centerCurrency: setting('centerCurrency'),
      leaveAfterDays: setting('leaveAfterDays'),
      ourLegalName: setting('ourLegalName'),
    },
    places: MANAGED_PLATFORMS.map((platform) => {
      const { active, perWeek } = slots.value[platform];
      const { used, thisWeek, waiting } = facts.places[platform];
      return {
        platform,
        platformName: managedText(`platform.${platform}`),
        used,
        thisWeek,
        active,
        perWeek,
        left: Math.max(0, Math.min(active - used, perWeek - thisWeek)),
        waiting,
      };
    }),
    trades: trades().map(({ key, label }) => ({ key, label: label.en ?? key })),
    tiktokTradeList: tradeListOf(stored.tiktokTradeList?.value),
  };
}
