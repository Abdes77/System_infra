// The shapes of managed advertising for staff (TADMS26a): each thing a staff screen shows (the briefs
// TADMS35 and TADMS36) has its member, and every state has an example that is accepted.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  ACCOUNT_REASONS,
  ACCOUNT_STATES,
  type AccountDetail,
  type AccountEntry,
  type AccountRow,
  accountDetailSchema,
  accountEntrySchema,
  accountRowSchema,
  DEPOSIT_CAUSES,
  DEPOSIT_FAILURES,
  DEPOSIT_STATES,
  type DepositAccount,
  type DepositRow,
  depositAccountSchema,
  depositListSchema,
  depositRowSchema,
  ERROR_CLASSES,
  INVOICE_VERDICTS,
  INVOICE_WHY,
  type InvoiceRow,
  invoiceRowSchema,
  type MissingInvoiceRow,
  missingInvoiceRowSchema,
  PAUSE_CAUSES,
  PAUSE_ENDS,
  PROTECTIONS,
  type REFUSALS,
  settingsViewSchema,
  type TaskRow,
  taskAboutSchema,
  taskListSchema,
  taskRowSchema,
} from '../src/index.ts';

const ID = '0197a000-0000-7000-8000-000000000001';
const AT = '2027-03-01T10:00:00.000Z';
const may = { mayAct: true, whyNot: null, whyNotText: null };
const mayNot = (whyNot: (typeof REFUSALS)[number]) => ({ mayAct: false, whyNot, whyNotText: 'no' });
const customer = { tenantId: ID, tenantName: 'Bakery' };
const platform = { platform: 'tiktok' as const, platformName: 'TikTok' };
const eur = { currency: 'EUR', currencyDigits: 2 };
const staff = { id: ID, name: 'Ada' };

const accountRow: AccountRow = {
  ...customer,
  ...platform,
  accountId: ID,
  externalId: '7111111111111111111',
  state: 'open',
  stateText: 'Open',
  reason: null,
  reasonText: null,
  since: AT,
  waitsFor: null,
  waitsForText: null,
  pause: null,
  ...eur,
  timeZone: 'Europe/Berlin',
  leftAtMostMinor: 1200,
  leftAtMostText: 'at most',
  closed: null,
  ...may,
};
const accountEntry: AccountEntry = {
  ...accountRow,
  nameToType: 'Bakery [zq41]',
  madeHow: 'api',
  madeHowText: 'by us',
  hold: false,
  barred: false,
  sentAt: AT,
  lookedAt: AT,
  nextLookAt: null,
  madeAt: AT,
  openedAt: AT,
  leaveAt: null,
  error: null,
  spentMinor: 5000,
  page: null,
  actions: {
    request: mayNot('account_exists'),
    hold: may,
    enter: may,
    enterPage: may,
    addTask: may,
    close: may,
    closeByForce: mayNot('no_right'),
  },
};
const taskRow: TaskRow = {
  id: ID,
  ...customer,
  ...platform,
  accountId: ID,
  externalId: null,
  for: 'staff',
  forText: 'staff',
  code: 'page_check',
  codeText: 'Look at it',
  state: 'open',
  stateText: 'Open',
  count: 1,
  openedAt: AT,
  lastAt: AT,
  link: 'https://business.tiktok.com/',
  nameToType: null,
  about: { kind: 'page', id: 'p1', label: 'Bakery' },
  missing: [],
  why: null,
  whyText: null,
  month: null,
  waiting: null,
  needMinor: null,
  currency: null,
  currencyDigits: null,
  depositId: null,
  chargeId: null,
  changeId: null,
  answers: [{ answer: 'allow', text: 'Allow' }],
  ...may,
  doneAt: null,
  doneBy: null,
  answer: null,
  answerText: null,
  note: null,
};
const depositRow: DepositRow = {
  id: ID,
  ...customer,
  ...platform,
  accountId: ID,
  externalId: '7111111111111111111',
  deltaMinor: 10_000,
  movedMinor: null,
  netMinor: null,
  ourCostMinor: null,
  balanceBeforeMinor: 0,
  ...eur,
  timeZone: 'Europe/Berlin',
  cause: 'top_up',
  causeText: 'in',
  state: 'done',
  stateText: 'Done',
  failedHow: null,
  failedHowText: null,
  isTransfer: true,
  transactionId: null,
  createdAt: AT,
  sentAt: AT,
  endedAt: AT,
  nextLookAt: null,
  waitsFor: null,
  waitsForText: null,
  error: null,
  note: null,
  ...may,
  settle: { ...mayNot('not_open'), mayFrom: null },
};
const depositAccount: DepositAccount = {
  ...customer,
  ...platform,
  accountId: ID,
  externalId: '7111111111111111111',
  state: 'open',
  stateText: 'Open',
  ...eur,
  timeZone: 'Europe/Berlin',
  putInMinor: 10_000,
  spentMinor: 9000,
  spentThrough: '2027-02-28',
  balanceMinor: 100,
  readAt: AT,
  leftAtMostMinor: 1000,
  leftAtMostText: 'at most',
  ourCostMinor: 0,
  minInMinor: 5000,
  maxBackMinor: null,
  backAskedAt: null,
  backAskedMinor: null,
  writeOffMinor: 900,
  writeOffDay: '2027-02-21',
  pause: null,
  ...may,
  back: may,
  writeOff: { ...may, mayFrom: null },
  rows: [depositRow],
};
const invoiceRow: InvoiceRow = {
  ...customer,
  ...platform,
  month: '2027-02',
  accountId: ID,
  externalId: '7111111111111111111',
  timeZone: 'Europe/Berlin',
  ...eur,
  invoicedMinor: 10_500,
  surchargeMinor: 500,
  taxMinor: 1900,
  withTaxMinor: 12_400,
  mediaMinor: 10_000,
  ourCostMinor: 2400,
  countedMinor: 10_000,
  ledgerMinor: 10_000,
  unexplainedMinor: 0,
  verdict: 'fits',
  verdictText: 'fits',
  why: [],
  comparedAt: AT,
  setBy: staff,
  accepted: { by: staff, at: AT, note: 'The rate of the country' },
  version: 2,
  ...may,
  accept: may,
};
const missingInvoiceRow: MissingInvoiceRow = {
  ...customer,
  ...platform,
  month: '2027-02',
  accountId: ID,
  externalId: '7111111111111111111',
  timeZone: 'Europe/Berlin',
  ...eur,
  countedMinor: 10_000,
  ledgerMinor: null,
  whyText: 'no line',
  ...may,
};
const money = { ...eur, receivedMinor: 50_000, freeMinor: null };
const gate = { code: 'no_invoice_comparison' as const, codeText: 'not yet' };
const accountDetail: AccountDetail = {
  ...customer,
  spendingRefused: gate,
  missingKeys: [{ key: 'advertising.managed', name: 'Managed accounts' }],
  details: [
    {
      member: 'trade',
      label: 'Trade',
      value: 'bakery',
      valueText: 'Bakery',
      source: 'tenant',
      sourceText: 'by the customer',
      needed: true,
    },
  ],
  detailsVersion: 1,
  changeDetails: may,
  trade: { key: 'bakery', label: 'Bakery', held: false, allowed: false },
  money,
  accounts: [accountEntry],
  deposits: [depositAccount],
  tasks: [taskRow],
};

const accepts = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
const code = (name: string, value: string) => ({ [name]: value, [`${name}Text`]: 'text' });

/** Does the schema have this member? A dot goes into an object or a list, also a nullable one. */
function has(schema: z.ZodType, path: string): boolean {
  let at = schema as unknown as { def: { type: string; innerType?: unknown; element?: unknown } };
  const open = () => {
    while (['nullable', 'optional', 'array'].includes(at.def.type)) {
      at = (at.def.innerType ?? at.def.element) as typeof at;
    }
    return (at as unknown as { shape?: Record<string, unknown> }).shape ?? {};
  };
  return path.split('.').every((name) => {
    const next = open()[name];
    if (next === undefined) return false;
    at = next as typeof at;
    return true;
  });
}

describe('a screen needs no second call', () => {
  const settings = 'settings.deposits.';
  it.each<[string, z.ZodType, string]>([
    // TADMS35, tasks
    ['the filters: who, kind, platform, customer', taskRowSchema, 'for code platform tenantId'],
    ['the customer and the platform by name', taskRowSchema, 'tenantName platformName'],
    ['the account', taskRowSchema, 'accountId externalId'],
    ['what to do, and since when', taskRowSchema, 'codeText openedAt lastAt count'],
    ['what is missing, and why it is to be done', taskRowSchema, 'missing.label whyText waiting'],
    ['the month of an invoice', taskRowSchema, 'month'],
    [
      'a short name for each kind, for the filter',
      taskListSchema,
      'kinds.code kinds.name kinds.for',
    ],
    ['the figure of our center', taskRowSchema, 'needMinor currency currencyDigits'],
    ['the link and the name to type', taskRowSchema, 'link nameToType'],
    ['how it may be ended', taskRowSchema, 'answers.answer answers.text mayAct whyNotText'],
    ['the deposit that ends it', taskRowSchema, 'depositId'],
    ['the trade or Page it is about', taskRowSchema, 'about.kind about.id about.label'],
    ['how it ended', taskRowSchema, 'doneAt doneBy.name answerText note'],
    ['whose it is, and whether it is open', taskRowSchema, 'forText stateText'],
    // TADMS35, accounts
    ['customers and platforms', accountRowSchema, 'tenantName platformName accountId externalId'],
    ['state, reason, since', accountRowSchema, 'stateText reasonText since waitsForText'],
    ['why it is paused', accountRowSchema, 'pause.causeText pause.since pause.endsWhenText'],
    ['how it is protected', accountRowSchema, 'protection.kindText protection.reasonText'],
    ['a closed account', accountRowSchema, 'closed.since closed.readOkAt closed.newMinor'],
    ['campaigns that still run there', accountRowSchema, 'closed.running closed.capped'],
    ['money that may be left', accountRowSchema, 'leftAtMostMinor leftAtMostText currencyDigits'],
    ['whether anything may be done', accountRowSchema, 'mayAct whyNotText'],
    ['request, hold, enter', accountEntrySchema, 'actions.request actions.hold actions.enter'],
    ['close, also by force', accountEntrySchema, 'actions.close actions.closeByForce'],
    ['a Page and its proof', accountEntrySchema, 'page.name page.stateText page.proofText'],
    ['until when it is proved', accountEntrySchema, 'page.provedUntil actions.enterPage'],
    ['what to type by hand', accountEntrySchema, 'nameToType currency timeZone hold'],
    ['who made it', accountEntrySchema, 'madeHowText madeAt openedAt'],
    ['the error', accountEntrySchema, 'error.classText error.code'],
    ['all of one customer', accountDetailSchema, 'accounts.state deposits.rows.state tasks.code'],
    ['what is missing of it', accountDetailSchema, 'missingKeys.name details.label trade.held'],
    ['why no money may go in', accountDetailSchema, 'spendingRefused.codeText'],
    // TADMS35, deposits and settings
    ['the state of a deposit', depositRowSchema, 'stateText causeText failedHowText waitsForText'],
    ['its amount', depositRowSchema, 'deltaMinor movedMinor netMinor currencyDigits timeZone'],
    ['who may settle it', depositRowSchema, 'mayAct settle.mayAct settle.whyNotText'],
    [
      'from when it may be tried again',
      depositAccountSchema,
      'writeOff.mayFrom rows.settle.mayFrom',
    ],
    ['the question before money moves', depositRowSchema, 'tenantName platformName externalId'],
    ['the money at an account', depositAccountSchema, 'putInMinor spentMinor balanceMinor readAt'],
    ['what is left, and our cost', depositAccountSchema, 'leftAtMostMinor ourCostMinor'],
    ['money back', depositAccountSchema, 'back.whyNotText maxBackMinor backAskedAt'],
    ['write off', depositAccountSchema, 'writeOffMinor writeOffDay writeOff.whyNotText'],
    ['received and free', depositListSchema, 'money.receivedMinor money.freeMinor'],
    ['the settings', settingsViewSchema, `${settings}label ${settings}value ${settings}default`],
    ['their version and right', settingsViewSchema, `${settings}version ${settings}needs`],
    ['who set them', settingsViewSchema, `${settings}setBy.name ${settings}setAt`],
    ['places left', settingsViewSchema, 'places.platformName places.left places.waiting'],
    ['trades and their numbers', settingsViewSchema, 'trades.label tiktokTradeList.name'],
    ['the gate beside the settings', settingsViewSchema, 'spendingRefused.codeText'],
    // TADMS36
    ['platform and month', invoiceRowSchema, 'platform platformName month'],
    ['a row per account', invoiceRowSchema, 'tenantName accountId externalId'],
    ['without tax and with it', invoiceRowSchema, 'invoicedMinor taxMinor withTaxMinor'],
    ['the decimals of the currency', invoiceRowSchema, 'currency currencyDigits'],
    ['the fee and our cost', invoiceRowSchema, 'surchargeMinor mediaMinor ourCostMinor'],
    ['the difference', invoiceRowSchema, 'countedMinor ledgerMinor unexplainedMinor'],
    [
      'compared before, and why it differs',
      invoiceRowSchema,
      'verdictText why.codeText comparedAt',
    ],
    ['put again or accept', invoiceRowSchema, 'version mayAct accept.whyNotText'],
    [
      'who accepted it, with the note',
      invoiceRowSchema,
      'accepted.by.name accepted.at accepted.note',
    ],
    ['an account without a line', missingInvoiceRowSchema, 'tenantName externalId countedMinor'],
    ['why it is there', missingInvoiceRowSchema, 'whyText mayAct currencyDigits'],
  ])('%s', (_part, schema, members) => {
    for (const member of members.split(' ')) expect(has(schema, member), member).toBe(true);
  });
});

describe('an example of each schema for each state', () => {
  it.each([...ACCOUNT_STATES])('an account that is %s', (state) => {
    const over = {
      state,
      ...(state === 'none' || state === 'closed'
        ? { accountId: null, externalId: null, since: null }
        : {}),
      ...(state === 'closed'
        ? {
            tenantId: null,
            tenantName: null,
            closed: {
              since: AT,
              readOkAt: null,
              failedSince: AT,
              newMinor: null,
              newAt: null,
              running: null,
              capped: false,
            },
          }
        : {}),
      ...(state === 'unknown' ? mayNot('in_doubt') : {}),
    };
    accountRowSchema.parse({ ...accountRow, ...over });
    accountEntrySchema.parse({ ...accountEntry, ...over });
  });
  it.each([...ACCOUNT_REASONS])('a request that waits for %s', (reason) => {
    accountRowSchema.parse({ ...accountRow, state: 'waiting', ...code('reason', reason) });
  });
  it.each(PAUSE_CAUSES.flatMap((c) => PAUSE_ENDS.map((e) => [c, e])))('paused: %s, %s', (c, e) => {
    const pause = { ...code('cause', c), since: AT, ...code('endsWhen', e) };
    accountRowSchema.parse({ ...accountRow, pause });
    depositAccountSchema.parse({ ...depositAccount, pause });
  });
  it.each([...PROTECTIONS])('protected: %s', (kind) => {
    const protection = { ...code('kind', kind), ...code('reason', 'no_figures') };
    accountRowSchema.parse({ ...accountRow, protection });
  });
  it.each([...ERROR_CLASSES])('an error of the class %s', (one) => {
    const error = { ...code('class', one), code: null };
    accountEntrySchema.parse({ ...accountEntry, error });
    depositRowSchema.parse({ ...depositRow, error });
  });
  it.each(DEPOSIT_CAUSES.flatMap((c) => DEPOSIT_STATES.map((s) => [c, s])))(
    'a deposit: %s, %s',
    (cause, state) => {
      const over = { cause, state, ...(state === 'unknown' ? mayNot('in_doubt') : {}) };
      depositRowSchema.parse({ ...depositRow, ...over });
    },
  );
  it.each([...DEPOSIT_FAILURES])('a deposit that failed by %s', (how) => {
    depositRowSchema.parse({ ...depositRow, state: 'failed', ...code('failedHow', how) });
  });
  const nothing = { countedMinor: null, ledgerMinor: null, unexplainedMinor: null };
  it('a line that fits, and one that was not compared', () => {
    expect(INVOICE_VERDICTS).toEqual(['not_compared', 'fits', 'differs']);
    invoiceRowSchema.parse(invoiceRow);
    const not = { ...code('verdict', 'not_compared'), comparedAt: null, accepted: null };
    invoiceRowSchema.parse({ ...invoiceRow, ...nothing, ...not });
  });
  it.each([...INVOICE_WHY])('a line that does not fit: %s', (why) => {
    const over = { ...code('verdict', 'differs'), why: [code('code', why)] };
    const figures = why === 'currency' ? nothing : {};
    invoiceRowSchema.parse({ ...invoiceRow, ...over, ...figures });
  });
  it('all of a customer, its money, and an account without a line', () => {
    accountDetailSchema.parse(accountDetail);
    depositListSchema.parse({
      ...customer,
      spendingRefused: null,
      money,
      accounts: [depositAccount],
    });
    missingInvoiceRowSchema.parse(missingInvoiceRow);
    taskRowSchema.parse(taskRow);
    taskAboutSchema.parse(taskRow.about);
  });
  it.each([
    ['JPY', 0],
    ['KWD', 3],
  ])('an amount in %s', (currency, currencyDigits) => {
    accountRowSchema.parse({ ...accountRow, currency, currencyDigits });
    invoiceRowSchema.parse({ ...invoiceRow, currency, currencyDigits });
  });
});

describe('what a row may not say', () => {
  const unknown = { state: 'unknown' };
  const inDoubt = { ...depositRow, ...unknown, ...mayNot('in_doubt') };
  const whyNot = (one: (typeof INVOICE_WHY)[number]) => [code('code', one)];
  it.each<[string, z.ZodType, object, object]>([
    ['a member nobody knows', accountRowSchema, accountRow, { token: 'x' }],
    ['the words of a platform', accountEntrySchema, accountEntry, { error: { message: 'x' } }],
    ['a code without its text', accountRowSchema, accountRow, { reason: 'funds' }],
    ['a text without its code', accountRowSchema, accountRow, { reasonText: 'x' }],
    ['an amount without its currency', depositRowSchema, depositRow, noCurrency()],
    ['a currency without its digits', depositRowSchema, depositRow, { currencyDigits: null }],
    ['half a unit', depositRowSchema, depositRow, { deltaMinor: 0.5 }],
    ['that it may not, and no reason', depositRowSchema, depositRow, { mayAct: false }],
    ['that it may, with a reason not to', depositRowSchema, depositRow, code('whyNot', 'done')],
    ['an instant without a zone', taskRowSchema, taskRow, { openedAt: '2027-03-01T10:00:00' }],
    [
      'an address that is not https',
      taskRowSchema,
      taskRow,
      { link: 'http://business.tiktok.com' },
    ],
    ['what is left without "at most"', accountRowSchema, accountRow, { leftAtMostText: null }],
    ['spent after closing, never read', accountRowSchema, accountRow, closed(null)],
    ['an account in doubt that is tried again', accountEntrySchema, accountEntry, unknown],
    ['a deposit in doubt that is sent again', depositRowSchema, depositRow, unknown],
    ['the next one beside a doubt', depositAccountSchema, depositAccount, { rows: [inDoubt] }],
    ['a balance without its instant', depositAccountSchema, depositAccount, { readAt: null }],
    ['a write-off without its day', depositAccountSchema, depositAccount, { writeOffDay: null }],
    ['who has to act, without a text', depositRowSchema, depositRow, { waitsFor: 'staff' }],
    ['a sum with tax that is none', invoiceRowSchema, invoiceRow, { withTaxMinor: 10_500 }],
    ['the fee as spending', invoiceRowSchema, invoiceRow, { mediaMinor: 10_500 }],
    ['a part of our cost', invoiceRowSchema, invoiceRow, { ourCostMinor: 1900 }],
    ['that a line fits, figures unknown', invoiceRowSchema, invoiceRow, { countedMinor: null }],
    ['that a line fits, nothing booked', invoiceRowSchema, invoiceRow, { ledgerMinor: null }],
    ['that a line fits, never compared', invoiceRowSchema, invoiceRow, { comparedAt: null }],
    ['that a line fits, and why not', invoiceRowSchema, invoiceRow, { why: whyNot('more') }],
    ['that it differs, and no why', invoiceRowSchema, invoiceRow, code('verdict', 'differs')],
    [
      'figures of another currency beside this one',
      invoiceRowSchema,
      invoiceRow,
      { ...code('verdict', 'differs'), why: whyNot('currency') },
    ],
    ['a sentence for the id', accountRowSchema, accountRow, { externalId: 'Your account' }],
  ])('%s', (_what, schema, row, over) => {
    expect(accepts(schema, row)).toBe(true);
    expect(accepts(schema, { ...row, ...over })).toBe(false);
  });

  function noCurrency() {
    return { currency: null, currencyDigits: null };
  }

  function closed(readOkAt: string | null) {
    const never = { failedSince: AT, newAt: null, running: null, capped: false };
    return { closed: { since: AT, readOkAt, newMinor: 0, ...never } };
  }
  it('what was spent after closing stands with a reading and a currency', () => {
    expect(accepts(accountRowSchema, { ...accountRow, ...closed(AT) })).toBe(true);
    const without = { ...noCurrency(), leftAtMostMinor: null };
    expect(accepts(accountRowSchema, { ...accountRow, ...without })).toBe(true);
    expect(accepts(accountRowSchema, { ...accountRow, ...without, ...closed(AT) })).toBe(false);
  });

  it('"at most" stands with what is left', () => {
    for (const schema of [accountRowSchema, depositAccountSchema]) {
      expect(schema.shape.leftAtMostMinor.description).toMatch(/^At most/);
    }
  });
});
