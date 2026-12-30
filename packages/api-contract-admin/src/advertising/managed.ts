// What staff are told about managed advertising accounts (Q41.1266, Q41.1262; TADM contract section
// 6, points 30, 31, 33 and 37): the shapes of the answers of `advertising.*`, and at the end the
// procedures. A member may be added, none renamed or removed.
//
// Each answer is complete for a screen: names beside ids, `<member>Text` beside each code (null
// together with it), the currency and its digits beside amounts, and for what can be done whether it
// may be tried and, when not, why. Amounts are whole minor units of the row's `currency`; what is
// not known is null and never 0. Instants are ISO texts in UTC; a day and a month are of
// `timeZone`, the account's. No member holds a credential, a lead or the words of a platform, and no
// answer to a customer uses these shapes.
import { ERRORS } from '@erp/api-contract';
import { z } from 'zod';
import { adminProcedure } from '../meta.ts';
import { ADVERTISING_MANAGER_PLATFORMS, advertisingManagerPlatformSchema } from './managers.ts';

// ---------- the codes ----------

/** `none`: never asked for. `closed`: closed and only watched; the customer may be gone. */
export const ACCOUNT_STATES = [
  'none',
  'waiting',
  'ready',
  'sending',
  'unknown',
  'made',
  'open',
  'refused',
  'leaving',
  'left',
  'closed',
] as const;

/** Why a request waits. The order is that of the server's list. */
export const ACCOUNT_REASONS = [
  'not_started',
  'stopped',
  'shut',
  'details',
  'trade_check',
  'trade_value',
  'identity',
  'funds',
  'manager',
  'old_account',
  'billing',
  'mistake',
  'unclear',
  'by_hand',
  'quota',
  'slot',
] as const;

/** Why nothing of an account runs. `unknown`: it is paused, and we do not know why. */
export const PAUSE_CAUSES = [
  'stopped',
  'limit',
  'total',
  'funds',
  'blind',
  'changed_outside',
  'staff',
  'tenant',
  'platform',
  'portfolio',
  'page_access',
  'unpaid',
  'module_off',
  'plan_over',
  'unknown',
] as const;
export const PAUSE_ENDS = [
  'money_received',
  'next_month',
  'staff',
  'tenant',
  'by_itself',
  'unknown',
] as const;

/** How well an account is kept from spending more than was paid. */
export const PROTECTIONS = ['limit_and_guard', 'guard', 'unknown'] as const;

/** Why something may not be done, or was refused. */
export const REFUSALS = [
  // of any row
  'no_right',
  'in_doubt',
  'under_way',
  'done',
  'not_found',
  'changed',
  /** The customer's database did not answer, or is being deleted: nobody looked. */
  'not_read',
  // of a task
  'ends_by_itself',
  'for_customer',
  'settle_deposit',
  'write_off',
  'nothing_to_check',
  'unknown_task',
  // of an account
  'no_account',
  'account_exists',
  'not_under_manager',
  'name_mismatch',
  'currency_mismatch',
  'account_in_use',
  'barred',
  'use_force',
  'close_sent',
  'closed',
  'opening',
  'money_out',
  'account_open',
  'keys_missing',
  'campaigns_left',
  // of money
  'no_invoice_comparison',
  'too_much',
  'too_early',
  'twin_open',
  'not_open',
  'nothing_there',
  'not_known',
] as const;

export const TASK_ANSWERS = ['allow', 'refuse', 'again', 'give_up'] as const;

export const DEPOSIT_CAUSES = [
  'top_up',
  'lower',
  'idle',
  'stopped',
  'leaving',
  'staff',
  'outside',
  'loss',
] as const;
export const DEPOSIT_STATES = ['ready', 'sending', 'unknown', 'done', 'failed'] as const;
export const DEPOSIT_FAILURES = ['answer', 'silence', 'staff'] as const;

export const INVOICE_VERDICTS = ['not_compared', 'fits', 'differs'] as const;
export const INVOICE_WHY = [
  'currency',
  'not_counted',
  'incomplete',
  'more',
  'less',
  'surcharge_unexpected',
  'surcharge_unknown',
  'surcharge_unsure',
  'ledger',
  'not_booked',
  'tax_unusual',
] as const;

/** The classes of an error of a platform; its own words are never shown. */
export const ERROR_CLASSES = [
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
] as const;

// ---------- the parts ----------

const id = z.uuid();
const text = z.string().min(1);
const instant = z.iso.datetime();
const day = z.iso.date();
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const minor = z.int();
const count = z.int().min(0);
/** The platform's id of an account. */
const externalId = z.string().regex(/^[!-~]{1,100}$/);

/** What must hold in each row, whatever it is about; the first member that breaks it, or null. */
function brokenMember(row: Readonly<Record<string, unknown>>): string | null {
  for (const [name, value] of Object.entries(row)) {
    if (name.endsWith('Text')) {
      const code = name.slice(0, -'Text'.length);
      if (code in row && (row[code] === null) !== (value === null)) return name;
    }
    if (name.endsWith('Minor') && value !== null && row.currency === null) return name;
  }
  if ('currency' in row && (row.currency === null) !== (row.currencyDigits === null)) {
    return 'currencyDigits';
  }
  return 'mayAct' in row && row.mayAct !== (row.whyNot === null) ? 'whyNot' : null;
}

type Row<S extends z.ZodRawShape> = z.output<z.ZodObject<S, z.core.$strict>>;
/** `alsoBroken`: the member that breaks what holds for this kind of row alone, or null. */
const row = <S extends z.ZodRawShape>(
  shape: S,
  alsoBroken: (value: Row<S>) => string | null = () => null,
) =>
  z.strictObject(shape).superRefine((value, ctx) => {
    const member = brokenMember(value as Record<string, unknown>) ?? alsoBroken(value as Row<S>);
    if (member !== null) {
      ctx.addIssue({ code: 'custom', path: [member], message: 'does not fit its row' });
    }
  });

const platform = {
  platform: advertisingManagerPlatformSchema,
  platformName: text,
};
/** Null: the customer is deleted, or the row is about none. */
const tenant = { tenantId: id.nullable(), tenantName: z.string().nullable() };
const customer = { tenantId: id, tenantName: z.string() };
/** Both null while the currency is not known. The digits are those of `@erp/money`. */
const currency = {
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  currencyDigits: z.int().min(0).max(4).nullable(),
};
const timeZone = z.string().nullable();
/** Whether it may be tried now; when not, why. */
const act = {
  mayAct: z.boolean(),
  whyNot: z.enum(REFUSALS).nullable(),
  whyNotText: text.nullable(),
};
const actionSchema = row(act);
/** One that time alone can allow. */
const timedActionSchema = row({
  ...act,
  /** From when it may be tried again (`twin_open`, `too_early`); null: time does not decide it. */
  mayFrom: instant.nullable(),
});
/** A member of staff. */
const person = z.strictObject({ id, name: z.string() });

const refusal = row({ code: z.enum(REFUSALS), codeText: text });
/** Why nothing may be spent or paid in for any managed account now; null: it may. */
const spendingRefused = refusal.nullable();

const errorSchema = row({
  class: z.enum(ERROR_CLASSES),
  classText: text,
  /** The platform's code; null when what it gave is no code. */
  code: z
    .string()
    .regex(/^[!-~]{1,100}$/)
    .nullable(),
});

const pauseSchema = row({
  cause: z.enum(PAUSE_CAUSES),
  causeText: text,
  since: instant,
  endsWhen: z.enum(PAUSE_ENDS),
  endsWhenText: text,
});

const protectionSchema = row({
  kind: z.enum(PROTECTIONS),
  kindText: text,
  /** Why it is no better, as a code; null: nothing to say. */
  reason: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/)
    .nullable(),
  reasonText: text.nullable(),
});

const leftAtMostMinor = minor
  .nullable()
  .describe(
    'At most what is left, never what is left: tax that the platform took may be in it. Nobody pays out or sends by it.',
  );

// ---------- accounts ----------

const accountShape = {
  ...tenant,
  ...platform,
  /** Ours; null: only its place is known. */
  accountId: id.nullable(),
  /** The platform's; null: there is none yet, or nobody knows it. */
  externalId: externalId.nullable(),
  state: z.enum(ACCOUNT_STATES),
  stateText: text,
  reason: z.enum(ACCOUNT_REASONS).nullable(),
  reasonText: text.nullable(),
  /** Since when it is so: the reason where there is one, else the state. */
  since: instant.nullable(),
  /** Who has to do something; null: nobody, it goes on by itself or is at its end. */
  waitsFor: z.enum(['staff', 'tenant']).nullable(),
  waitsForText: text.nullable(),
  /** Null: nothing holds it. */
  pause: pauseSchema.nullable(),
  /** Not there: nobody was asked. */
  protection: protectionSchema.optional(),
  ...currency,
  timeZone,
  leftAtMostMinor,
  /** Null: at no account money of ours can lie. */
  leftAtMostText: text.nullable(),
  /** What was seen since the account was closed; null: it is not closed. */
  closed: z
    .strictObject({
      since: instant,
      /** The last whole reading, and since when readings fail. */
      readOkAt: instant.nullable(),
      failedSince: instant.nullable(),
      /** Spent after closing, in the row's currency; null: never read whole, or no currency. */
      newMinor: minor.nullable(),
      newAt: instant.nullable(),
      /** Campaigns still to stop; null: never listed. */
      running: count.nullable(),
      /** True only where the platform took a cap. */
      capped: z.boolean(),
    })
    .nullable(),
  /** Whether staff may change this account now. In doubt: never. */
  ...act,
};

/** No amount without "at most", none after closing that nobody read, no second try in doubt. */
function brokenAccount(value: Row<typeof accountShape>): string | null {
  const { closed } = value;
  if (value.leftAtMostMinor !== null && value.leftAtMostText === null) return 'leftAtMostText';
  if (closed && closed.newMinor !== null && (value.currency === null || closed.readOkAt === null)) {
    return 'closed';
  }
  return value.state === 'unknown' && value.mayAct ? 'mayAct' : null;
}

/** One account in `accounts.list`. */
export const accountRowSchema = row(accountShape, brokenAccount);
export type AccountRow = z.infer<typeof accountRowSchema>;

const accountEntryShape = {
  ...accountShape,
  /** The exact name for an account made by hand, with `currency` and `timeZone`; null: not known yet. */
  nameToType: text.nullable(),
  madeHow: z.enum(['api', 'hand']).nullable(),
  madeHowText: text.nullable(),
  /** Staff make it by hand: the machine does not. */
  hold: z.boolean(),
  /** Closed or given up by staff: it does not begin again by itself. */
  barred: z.boolean(),
  sentAt: instant.nullable(),
  lookedAt: instant.nullable(),
  nextLookAt: instant.nullable(),
  madeAt: instant.nullable(),
  openedAt: instant.nullable(),
  /** When it leaves; null: it does not. */
  leaveAt: instant.nullable(),
  error: errorSchema.nullable(),
  /** The known spending of the account. */
  spentMinor: minor.nullable(),
  /** The Page, or the account of the platform, that the advertisements show; null: none is named. */
  page: row({
    id: text,
    name: z.string().nullable(),
    state: z.enum(['none', 'asked', 'granted']),
    stateText: text,
    askedAt: instant.nullable(),
    /** What shows that it is the customer's, and since and until when it was shown; null: nothing. */
    proof: z.enum(['signed_in', 'staff']).nullable(),
    proofText: text.nullable(),
    provedFrom: instant.nullable(),
    provedUntil: instant.nullable(),
  }).nullable(),
  actions: z.strictObject({
    request: actionSchema,
    hold: actionSchema,
    enter: actionSchema,
    enterPage: actionSchema,
    addTask: actionSchema,
    close: actionSchema,
    /** Sends nothing and waits for nothing: for what `close` cannot end. */
    closeByForce: actionSchema,
  }),
};
/** One account of the customer in `accounts.get`; `none` for a platform it never had. */
export const accountEntrySchema = row(accountEntryShape, brokenAccount);
export type AccountEntry = z.infer<typeof accountEntrySchema>;

// ---------- tasks ----------

/**
 * The trade or the Page that a check is about, as it stands now. An answer gives it back as it is. For
 * `trade_value` the trade that has no number.
 */
export const taskAboutSchema = z.strictObject({
  kind: z.enum(['trade', 'page']),
  id: text.max(200),
  label: z.string().max(500),
});
export type TaskAbout = z.infer<typeof taskAboutSchema>;

/** One task in `tasks.list`; also a customer's own, which staff see and do not end. */
export const taskRowSchema = row({
  id,
  ...tenant,
  /** Null: a task of no single platform. */
  platform: platform.platform.nullable(),
  platformName: text.nullable(),
  accountId: id.nullable(),
  externalId: externalId.nullable(),
  for: z.enum(['staff', 'tenant']),
  forText: text,
  code: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/),
  /** What to do and why. */
  codeText: text,
  state: z.enum(['open', 'done']),
  stateText: text,
  /** How often it was asked for, first and last. */
  count: z.int().min(1),
  openedAt: instant,
  lastAt: instant,
  /** Where it is done at the platform; null: not there, or no page of the platform names the address. */
  link: z.url({ protocol: /^https$/ }).nullable(),
  nameToType: text.nullable(),
  about: taskAboutSchema.nullable(),
  /** The members of the customer's data that are missing. */
  missing: z.array(z.strictObject({ member: text, label: text })),
  /** Why it must be closed by hand. */
  why: z.enum(['spending', 'unread']).nullable(),
  whyText: text.nullable(),
  /** The month of the invoice that does not fit. */
  month: month.nullable(),
  /** How many requests wait. */
  waiting: count.nullable(),
  /** What all customers' accounts together need for the next day at our own center. */
  needMinor: count.nullable(),
  ...currency,
  /** Ours, for the money that the task is about. */
  depositId: id.nullable(),
  chargeId: id.nullable(),
  changeId: id.nullable(),
  /** What may be answered; an answer of null: it is done. */
  answers: z.array(z.strictObject({ answer: z.enum(TASK_ANSWERS).nullable(), text })),
  /** Whether it may be ended with one of `answers`. */
  ...act,
  /** How it ended; all null while it is open, all but the instant for one that ended by itself. */
  doneAt: instant.nullable(),
  doneBy: person.nullable(),
  answer: z.enum(TASK_ANSWERS).nullable(),
  answerText: text.nullable(),
  /** Of staff, never for the customer. */
  note: z.string().nullable(),
});
export type TaskRow = z.infer<typeof taskRowSchema>;

// ---------- money at the platform ----------

/** One movement of money between our own center and an account. */
export const depositRowSchema = row(
  {
    id,
    ...customer,
    ...platform,
    accountId: id,
    externalId: externalId.nullable(),
    /** Above 0: put in. Below 0: brought back, or a loss. */
    deltaMinor: minor,
    /** What the platform took from us, tax included, and what of it arrived; null until it is in its list. */
    movedMinor: minor.nullable(),
    netMinor: minor.nullable(),
    /** The tax that the list proved, or the loss that stands. */
    ourCostMinor: minor.nullable(),
    /** The balance that was read before it was sent. */
    balanceBeforeMinor: minor.nullable(),
    ...currency,
    timeZone,
    cause: z.enum(DEPOSIT_CAUSES),
    causeText: text,
    state: z.enum(DEPOSIT_STATES),
    stateText: text,
    failedHow: z.enum(DEPOSIT_FAILURES).nullable(),
    failedHowText: text.nullable(),
    /** False: the platform does not say that this entry of its list is a transfer; staff settle it. */
    isTransfer: z.boolean(),
    transactionId: z.string().nullable(),
    createdAt: instant,
    sentAt: instant.nullable(),
    endedAt: instant.nullable(),
    nextLookAt: instant.nullable(),
    /** Null: nobody, it goes on by itself or is at its end. */
    waitsFor: z.literal('staff').nullable(),
    /** What they have to find out. */
    waitsForText: text.nullable(),
    error: errorSchema.nullable(),
    /** Of staff, never for the customer. */
    note: z.string().nullable(),
    /** Whether another movement may be asked for beside this one. In doubt: never. */
    ...act,
    /** Say what became of it: it arrived, or it did not. */
    settle: timedActionSchema,
  },
  (value) => (value.state === 'unknown' && value.mayAct ? 'mayAct' : null),
);
export type DepositRow = z.infer<typeof depositRowSchema>;

/** The money at one account. */
export const depositAccountSchema = row(
  {
    ...customer,
    ...platform,
    accountId: id,
    externalId: externalId.nullable(),
    state: z.enum(ACCOUNT_STATES),
    stateText: text,
    ...currency,
    timeZone,
    /** What counts as put in: without tax that an entry proved, with what is in doubt. */
    putInMinor: minor.nullable(),
    /** Known spending, and the last day of it. */
    spentMinor: minor.nullable(),
    spentThrough: day.nullable(),
    balanceMinor: minor.nullable(),
    /** When the balance was asked for. */
    readAt: instant.nullable(),
    leftAtMostMinor,
    leftAtMostText: text,
    /** Tax that the platform's list proved, and the losses that stand. */
    ourCostMinor: minor.nullable(),
    /** The smallest amount that can be put in, and the most that can come back. */
    minInMinor: count.nullable(),
    maxBackMinor: count.nullable(),
    /** Staff asked for money back; without an amount: all. */
    backAskedAt: instant.nullable(),
    backAskedMinor: minor.nullable(),
    /** What may be written off now, by the reading of that day; null: no reading proves anything yet. */
    writeOffMinor: count.nullable(),
    writeOffDay: day.nullable(),
    pause: pauseSchema.nullable(),
    /** Whether money may be moved here now. In doubt: never. */
    ...act,
    back: actionSchema,
    writeOff: timedActionSchema,
    /** The newest first. */
    rows: z.array(depositRowSchema),
  },
  // A figure of a day stands with its day; and one movement in doubt holds the next.
  (value) => {
    if (value.balanceMinor !== null && value.readAt === null) return 'readAt';
    if (value.writeOffMinor !== null && value.writeOffDay === null) return 'writeOffDay';
    return value.mayAct && value.rows.some((one) => one.state === 'unknown') ? 'mayAct' : null;
  },
);
export type DepositAccount = z.infer<typeof depositAccountSchema>;

/** What the customer paid us for advertising, and what of it is held by no account. */
const customerMoneySchema = row({
  ...currency,
  receivedMinor: minor.nullable(),
  freeMinor: minor.nullable(),
});

/** The answer of `deposits.list`. */
export const depositListSchema = z.strictObject({
  ...customer,
  spendingRefused,
  money: customerMoneySchema,
  accounts: z.array(depositAccountSchema),
});
export type DepositList = z.infer<typeof depositListSchema>;

/** The answer of `accounts.get`: all of one customer. */
export const accountDetailSchema = z.strictObject({
  ...customer,
  spendingRefused,
  /** Features that managed accounts need and the customer does not have. */
  missingKeys: z.array(z.strictObject({ key: text, name: text })),
  /** What the platforms must be told, each member of the list, with where it came from. */
  details: z.array(
    row({
      member: text,
      label: text,
      /** Null: not known. */
      value: z.string().nullable(),
      /** As a person reads it: the name of a trade for its key. */
      valueText: z.string().nullable(),
      source: z.enum(['tenant', 'staff', 'entity', 'stripe', 'knowledge']).nullable(),
      sourceText: text.nullable(),
      /** A platform cannot do without it. */
      needed: z.boolean(),
    }),
  ),
  detailsVersion: count,
  changeDetails: actionSchema,
  /** `held`: staff must look at such a trade first. `allowed`: they did, for this customer. */
  trade: z
    .strictObject({ key: text, label: text, held: z.boolean(), allowed: z.boolean() })
    .nullable(),
  money: customerMoneySchema,
  accounts: z.array(accountEntrySchema),
  deposits: z.array(depositAccountSchema),
  tasks: z.array(taskRowSchema),
});
export type AccountDetail = z.infer<typeof accountDetailSchema>;

// ---------- invoices ----------

const invoiceShape = {
  ...tenant,
  ...platform,
  month,
  accountId: id.nullable(),
  externalId,
  timeZone,
  ...currency,
  /** Before tax, with the country fee. */
  invoicedMinor: count,
  /** The country fee; null: the invoice names none. */
  surchargeMinor: count.nullable(),
  taxMinor: count,
  /** What the platform asks of us: `invoicedMinor` and the tax. Never an amount of the customer's. */
  withTaxMinor: count,
  /** Without fee and tax: the only part that is compared; null while the fee is not certain. */
  mediaMinor: count.nullable(),
  /** Fee and tax. */
  ourCostMinor: count.nullable(),
  /**
   * What the platform's figures say was spent, and what we booked for the customer; null too when
   * that is in another currency than the line's (`why`: `currency`).
   */
  countedMinor: minor.nullable(),
  ledgerMinor: minor.nullable(),
  /** The largest difference that no expected fee explains, with its sign. */
  unexplainedMinor: minor.nullable(),
  verdict: z.enum(INVOICE_VERDICTS),
  verdictText: text,
  why: z.array(row({ code: z.enum(INVOICE_WHY), codeText: text })),
  comparedAt: instant.nullable(),
  setBy: person,
  /** Who accepted the tax of this line; null: nobody. The note never leaves the staff side. */
  accepted: z.strictObject({ by: person, at: instant, note: z.string().nullable() }).nullable(),
  version: z.int().min(1),
  /** Whether the line may be put again. */
  ...act,
  accept: actionSchema,
};

/** The parts add up, and "fits" is said only of a line that was compared with figures we know. */
function brokenInvoice(value: Row<typeof invoiceShape>): string | null {
  const { invoicedMinor, surchargeMinor, taxMinor, mediaMinor, ourCostMinor, verdict } = value;
  if (value.withTaxMinor !== invoicedMinor + taxMinor) return 'withTaxMinor';
  if (surchargeMinor !== null) {
    if (mediaMinor !== null && mediaMinor !== invoicedMinor - surchargeMinor) return 'mediaMinor';
    if (ourCostMinor !== null && ourCostMinor !== surchargeMinor + taxMinor) return 'ourCostMinor';
  }
  const { countedMinor, ledgerMinor } = value;
  const compared = [countedMinor, ledgerMinor, value.unexplainedMinor];
  const mayCompare =
    verdict !== 'not_compared' && !value.why.some((one) => one.code === 'currency');
  if (!mayCompare && compared.some((one) => one !== null)) return 'countedMinor';
  if ((verdict === 'not_compared') !== (value.comparedAt === null)) return 'comparedAt';
  if ((verdict === 'differs') !== value.why.length > 0) return 'why';
  return verdict === 'fits' && (countedMinor === null || ledgerMinor === null) ? 'verdict' : null;
}
/** One line of a platform's invoice, as staff put it in and as it was compared. */
export const invoiceRowSchema = row(invoiceShape, brokenInvoice);
export type InvoiceRow = z.infer<typeof invoiceRowSchema>;

/** An account that spent in the month and has no line. */
export const missingInvoiceRowSchema = row({
  ...tenant,
  ...platform,
  month,
  accountId: id.nullable(),
  externalId,
  timeZone,
  ...currency,
  countedMinor: minor.nullable(),
  ledgerMinor: minor.nullable(),
  whyText: text,
  /** Whether a line may be put in. */
  ...act,
});
export type MissingInvoiceRow = z.infer<typeof missingInvoiceRowSchema>;

// ---------- settings ----------

const perPlatform = <S extends z.ZodType>(value: S) =>
  z.strictObject(
    Object.fromEntries(ADVERTISING_MANAGER_PLATFORMS.map((p) => [p, value])) as Record<
      (typeof ADVERTISING_MANAGER_PLATFORMS)[number],
      S
    >,
  );

const setting = <S extends z.ZodType>(value: S) =>
  row({
    label: text,
    /** What holds now: the default when nothing is set, or when what is stored cannot be read. */
    value,
    default: value,
    state: z.enum(['set', 'unset', 'unreadable']),
    stateText: text,
    /** To give back with a change; 0: nothing is stored. */
    version: count,
    setBy: person.nullable(),
    setAt: instant.nullable(),
    /** The permission that a change wants. */
    needs: z.enum(['advertising.manage', 'advertising.money']),
    ...act,
  });

/** The answer of `advertising.managedSettings.get`. */
export const settingsViewSchema = z.strictObject({
  /** Beside `opening` and `deposits`: both can be on while this refuses. */
  spendingRefused,
  settings: z.strictObject({
    opening: setting(perPlatform(z.boolean()).extend({ all: z.boolean() })),
    slots: setting(perPlatform(z.strictObject({ active: count, perWeek: count }))),
    deposits: setting(z.strictObject({ on: z.boolean() })),
    heldTrades: setting(z.array(text)),
    /** Our trade to TikTok's number; null: none is set. */
    tiktokTrades: setting(z.record(z.string(), z.string()).nullable()),
    ourAddress: setting(
      z
        .strictObject({
          street: z.string(),
          city: z.string(),
          region: z.string(),
          postalCode: z.string(),
          country: z.string(),
        })
        .nullable(),
    ),
    centerCurrency: setting(currency.currency),
    leaveAfterDays: setting(z.int().min(1)),
    ourLegalName: setting(text.nullable()),
  }),
  /** How many accounts can still be made, in the order of the platforms. */
  places: z.array(
    z.strictObject({
      ...platform,
      /** Used up, and taken in the last 7 days. */
      used: count,
      thisWeek: count,
      active: count,
      perWeek: count,
      left: count,
      /** Customers that wait for a place. */
      waiting: count,
    }),
  ),
  /** The trades that `heldTrades` and `tiktokTrades` name. */
  trades: z.array(z.strictObject({ key: text, label: text })),
  /** TikTok's own list, to find its numbers in; null: it was never read. Nobody sets it. */
  tiktokTradeList: z
    .array(z.strictObject({ id: text, name: z.string(), parentId: text.nullable() }))
    .nullable(),
});
export type SettingsView = z.infer<typeof settingsViewSchema>;

// ---------- the procedures ----------

/** What `code` of `tasks.list` takes for every alarm at once; one alarm is `alarm_<code>`. */
export const ALARM_KIND = 'alarm';

const taskListInputSchema = z.strictObject({
  for: z.enum(['staff', 'tenant']).optional(),
  code: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,63}$/)
    .optional(),
  platform: advertisingManagerPlatformSchema.optional(),
  tenantId: id.optional(),
  state: z.enum(['open', 'done']).default('open'),
  /** The `nextCursor` of the page before, with the same filters. */
  cursor: z.string().max(200).nullish(),
});

/** The answer of `advertising.tasks.list`. */
export const taskListSchema = z.strictObject({
  /** The oldest first, at most 100. */
  tasks: z.array(taskRowSchema),
  nextCursor: z.string().nullable(),
  /** Every kind of task by a short name, for the filter: `code` is what the input takes. */
  kinds: z.array(z.strictObject({ code: text, name: text, for: z.enum(['staff', 'tenant']) })),
});
export type TaskList = z.infer<typeof taskListSchema>;

const tasks = {
  /**
   * The tasks of all customers. `about` and what the customer's request says (`accountId`,
   * `externalId`, `nameToType`) are read for open tasks of staff; one that could not be read says
   * `not_read` where the answer hangs on it, and the list is answered all the same. Each customer
   * whose data is read gets the row `staff_access.advertising_read` in its own log.
   */
  list: adminProcedure('advertising.read').input(taskListInputSchema).output(taskListSchema),
  /**
   * Asks the customer for one of two things. One that is asked for already is only counted again.
   * `VALIDATION` `not_at_platform` (path `platform`): the platform wants no consent for a page, or
   * asks for it in another way.
   */
  add: adminProcedure('advertising.manage')
    .input(
      z.strictObject({
        tenantId: id,
        platform: advertisingManagerPlatformSchema,
        code: z.enum(['verification', 'page_access']),
      }),
    )
    .output(z.object({ ok: z.literal(true) })),
};

const settingKeySchema = settingsViewSchema.shape.settings.keyof();

/** The data of the `CONFLICT` of `managedSettings.set`: what holds now, and the version to give back. */
export const settingConflictSchema = z.strictObject({
  reason: z.literal('changed_since'),
  value: z.unknown(),
  version: count,
});

const managedSettings = {
  get: adminProcedure('advertising.read').output(settingsViewSchema),
  /**
   * Replaces one setting whole. `deposits` and `slots` want `advertising.money` too, which the
   * handler asks for: `FORBIDDEN`. `version` is the one of `get`, 0 while nothing is stored.
   * `VALIDATION` names the member of `value` by its path (`value` for the whole).
   */
  set: adminProcedure('advertising.manage')
    .errors({ CONFLICT: { ...ERRORS.CONFLICT, data: settingConflictSchema } })
    .input(
      z.strictObject({
        key: settingKeySchema,
        value: z.unknown(),
        version: count.max(2_147_483_647),
      }),
    )
    .output(
      z.strictObject({
        key: settingKeySchema,
        version: count,
        /** Trades that staff no longer look at first, after a new list `heldTrades`. */
        freedTrades: z.array(z.strictObject({ key: text, label: text })),
      }),
    ),
};

/** Of the router `advertising`; other tracks add their own members beside these. */
export const managedAdvertising = { tasks, managedSettings };
