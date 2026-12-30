// The platforms' invoices, compared (Q41.1262, Q41.1260; TADM contract section 6, points 16, 30 and 37,
// and section 7). Staff put in what a platform charged us for each account in a month. Each line is
// stored with its verdict (`judgeInvoice` of @erp/server) in one transaction; after it the staff task
// `invoice_mismatch` of the account is put or ended. Nothing is booked and nothing is sent.
//
// The figures and the ledger come from an `InvoiceSource`, whose functions open the customer's database
// themselves, as staff do. A figure that cannot be had counts as not known, so its line is never right.
//
// The task is one for each account, not for each month: it stays while any compared line of the account
// is wrong, and names a month that is. `settleTasks` reads that anew each time, so a kill between a line
// and its task is put right when a line of the account is compared again.
import { authDb, type SqlRunner } from '@erp/db';
import {
  endAdsTask,
  type InvoiceInput,
  type InvoiceVerdict,
  type InvoiceWhy,
  instant,
  judgeInvoice,
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  putAdsTask,
} from '@erp/server';
import { mapLimit } from '../fleet/health.ts';

/** One account of a customer in one month. */
export interface InvoicePlace {
  tenantId: string;
  /** Our own id of the account. */
  accountId: string;
  platform: ManagedPlatform;
  /** `YYYY-MM`, in the account's zone. */
  month: string;
}

/** Where the comparison gets what it compares with; null: not known. */
export interface InvoiceSource {
  /** Our id of the customer's account with this id at the platform. Without it nothing else is asked. */
  accountOf(at: {
    tenantId: string;
    platform: ManagedPlatform;
    externalId: string;
  }): Promise<string | null>;
  /** What the platform's figures say was spent. */
  countedOf(at: InvoicePlace): Promise<InvoiceInput['counted']>;
  /** What the customer's ledger has booked. */
  ledgerOf(at: InvoicePlace): Promise<InvoiceInput['ledger']>;
  /** The country fee to be expected; 0 and 0 where none can be. */
  expectedOf(at: InvoicePlace): Promise<InvoiceInput['expected']>;
}

/** One line as staff type it in, in whole minor units of its currency. */
export interface InvoiceLine {
  /** The account's id at the platform. */
  externalId: string;
  /** Before tax, with the country fee. */
  invoicedMinor: number;
  /** The country fee that the invoice names; null: it names none. */
  surchargeMinor: number | null;
  taxMinor: number;
  currency: string;
  /** Of the line it replaces; null: there is none yet. */
  version: number | null;
}

export interface InvoiceAnswer {
  externalId: string;
  /**
   * `unknown`: no account of ours has this id. `refused`: the line contradicts itself (a fee above the
   * invoiced amount, an amount that is none, no currency). `conflict`: the version is not the present
   * one. Only a line that is `stored` was written.
   */
  answer: 'stored' | 'unknown' | 'refused' | 'conflict';
  verdict: InvoiceVerdict | null;
}

export const INVOICE_LINES_MAX = 500;
/** Lines, and tasks, at once: no more than the connections of the platform's pool. */
const AT_ONCE = 4;
/** Two amounts together, or one less the other, are still a safe whole number. */
const AMOUNT_MAX = Math.floor(Number.MAX_SAFE_INTEGER / 2);
const NOTE_MAX = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MONTH = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
const CURRENCY = /^[A-Z]{3}$/;
/** As the tasks have it: all five platforms number their accounts. */
const EXTERNAL_ID = /^[0-9]{1,30}$/;

const isSum = (value: number): boolean =>
  Number.isSafeInteger(value) && Math.abs(value) <= AMOUNT_MAX;
const isAmount = (value: number): boolean => isSum(value) && value >= 0;

const holds = (line: InvoiceLine): boolean =>
  isAmount(line.invoicedMinor) &&
  isAmount(line.taxMinor) &&
  (line.surchargeMinor === null ||
    (isAmount(line.surchargeMinor) && line.surchargeMinor <= line.invoicedMinor)) &&
  CURRENCY.test(line.currency);

/** What every call names; a mistake of the caller, so it throws before anything is read. */
function checkCall(platform: ManagedPlatform, month: string, by: string): void {
  if (!MANAGED_PLATFORMS.includes(platform)) throw new TypeError('invoices: unknown platform');
  if (!MONTH.test(month)) throw new TypeError('invoices: the month is YYYY-MM');
  if (!UUID.test(by)) throw new TypeError('invoices: wants the staff user');
}

// ---------- what a line is compared with ----------

interface Figures extends Pick<InvoiceInput, 'counted' | 'ledger' | 'expected'> {
  tenantId: string | null;
  accountId: string | null;
}
const NO_FIGURES = { accountId: null, counted: null, ledger: null, expected: null } as const;

/** Asks the source. What fails, or is no figure, is not known, and the others are asked all the same. */
async function figuresOf(
  source: InvoiceSource,
  tenantId: string | null,
  platform: ManagedPlatform,
  month: string,
  externalId: string,
): Promise<Figures> {
  if (tenantId === null) return { tenantId, ...NO_FIGURES };
  const known = async <T>(
    what: string,
    ask: () => Promise<T | null>,
    good: (value: T) => boolean,
  ): Promise<T | null> => {
    let error = 'no_figure';
    try {
      const value = await ask();
      if (value === null || good(value)) return value;
    } catch (thrown) {
      // The class only: a message can hold what was read.
      error = thrown instanceof Error ? thrown.name : 'unknown';
    }
    console.warn('ads.invoice_figure_unread', { tenantId, platform, what, error });
    return null;
  };
  const accountId = await known(
    'account',
    () => source.accountOf({ tenantId, platform, externalId }),
    (id) => UUID.test(id),
  );
  if (accountId === null) return { tenantId, ...NO_FIGURES };
  const at: InvoicePlace = { tenantId, accountId, platform, month };
  const [counted, ledger, expected] = await Promise.all([
    known(
      'counted',
      () => source.countedOf(at),
      (one) => isSum(one.minor) && CURRENCY.test(one.currency) && typeof one.complete === 'boolean',
    ),
    known(
      'ledger',
      () => source.ledgerOf(at),
      (one) => isSum(one.minor) && CURRENCY.test(one.currency),
    ),
    known(
      'expected',
      () => source.expectedOf(at),
      (one) => isAmount(one.lowMinor) && isAmount(one.highMinor) && one.lowMinor <= one.highMinor,
    ),
  ]);
  return { tenantId, accountId, counted, ledger, expected };
}

// ---------- one line and its verdict ----------

/** The customer that has each account now, null for none; an id that no place has is not in the answer. */
async function tenantsOf(
  db: SqlRunner,
  platform: ManagedPlatform,
  externalIds: readonly string[],
): Promise<Map<string, string | null>> {
  const rows = await db.query<{ external_id: string; tenant_id: string | null }>(
    `select external_id, tenant_id::text as tenant_id from platform.ads_slots
      where platform = $1::text and external_id = any($2::text[])`,
    [platform, externalIds],
  );
  return new Map(rows.map((row) => [row.external_id, row.tenant_id]));
}

/**
 * The tax rate, in basis points of the invoiced amount, of the line of this account that staff accepted
 * last; null: none. Never of a line that merely fitted: the rate would creep a little each month and
 * nobody would be asked. Nor of the line of `month`, whose own acceptance ends when it is replaced.
 */
async function acceptedRate(
  tx: SqlRunner,
  platform: ManagedPlatform,
  externalId: string,
  month: string,
): Promise<number | null> {
  const [line] = await tx.query<{ invoiced: string; tax: string }>(
    `select invoiced_minor::text as invoiced, tax_minor::text as tax
       from platform.ads_invoice_lines
      where platform = $1::text and external_id = $2::text and month <> $3::text
        and accepted_at is not null and invoiced_minor > 0
      order by accepted_at desc, month desc limit 1`,
    [platform, externalId, month],
  );
  if (!line) return null;
  const [invoiced, tax] = [BigInt(line.invoiced), BigInt(line.tax)];
  // Rounded to the nearest basis point.
  return Number((tax * 20_000n + invoiced) / (2n * invoiced));
}

interface Call {
  platform: ManagedPlatform;
  month: string;
  setBy: string;
  now: string;
}

/** Writes the line with its verdict; null: `version` is not the present one, and nothing was written. */
const storeLine = (
  line: InvoiceLine,
  figures: Figures,
  { platform, month, setBy, now }: Call,
): Promise<{ verdict: InvoiceVerdict; tenantId: string | null } | null> =>
  authDb('admin').transaction(async (tx) => {
    const { externalId, invoicedMinor, surchargeMinor, taxMinor, currency } = line;
    // Again, with the customer's row locked before the line, as `deleteTenant` does: a customer that
    // left while its figures were read is not written, and those figures are nobody's.
    let tenantId = (await tenantsOf(tx, platform, [externalId])).get(externalId) ?? null;
    if (tenantId !== null) {
      const found = await tx.query(
        'select id from platform.tenants where id = $1::uuid for key share',
        [tenantId],
      );
      if (found.length === 0) tenantId = null;
    }
    const { accountId, counted, ledger, expected } =
      tenantId === figures.tenantId ? figures : NO_FIGURES;

    const [present] = await tx.query<{ version: number }>(
      `select version from platform.ads_invoice_lines
        where platform = $1::text and month = $2::text and external_id = $3::text for update`,
      [platform, month, externalId],
    );
    if ((present?.version ?? null) !== line.version) return null;

    const verdict = judgeInvoice({
      counted,
      line: { invoicedMinor, surchargeMinor, taxMinor, currency },
      expected,
      ledger,
      knownTaxBp: await acceptedRate(tx, platform, externalId, month),
    });
    // An amount of another currency is never stored beside this line's.
    const comparable = !verdict.why.includes('currency');
    const written = await tx.query(
      present
        ? `update platform.ads_invoice_lines
              set tenant_id = $4::uuid, account_id = $5::uuid, invoiced_minor = $6::bigint,
                  surcharge_minor = $7::bigint, tax_minor = $8::bigint, currency = $9::text,
                  counted_minor = $10::bigint, ledger_minor = $11::bigint,
                  unexplained_minor = $12::bigint, why = $13::text[], ok = $14::boolean,
                  compared_at = $15::text::timestamptz, set_by = $16::uuid,
                  accepted_by = null, accepted_at = null, accepted_note = null,
                  version = version + 1
            where platform = $1::text and month = $2::text and external_id = $3::text
           returning version`
        : `insert into platform.ads_invoice_lines
             (platform, month, external_id, tenant_id, account_id, invoiced_minor, surcharge_minor,
              tax_minor, currency, counted_minor, ledger_minor, unexplained_minor, why, ok,
              compared_at, set_by)
           values ($1::text, $2::text, $3::text, $4::uuid, $5::uuid, $6::bigint, $7::bigint,
                   $8::bigint, $9::text, $10::bigint, $11::bigint, $12::bigint, $13::text[],
                   $14::boolean, $15::text::timestamptz, $16::uuid)
           on conflict (platform, month, external_id) do nothing returning version`,
      [
        platform,
        month,
        externalId,
        tenantId,
        accountId,
        invoicedMinor,
        surchargeMinor,
        taxMinor,
        currency,
        comparable ? (counted?.minor ?? null) : null,
        comparable ? (ledger?.minor ?? null) : null,
        verdict.unexplainedMinor,
        verdict.why,
        verdict.ok,
        now,
        setBy,
      ],
    );
    // Of two first lines at once the second waited for the first and wrote nothing.
    return written.length === 0 ? null : { verdict, tenantId };
  });

// ---------- the task of an account ----------

const MISMATCH = 'invoice_mismatch';

interface WrongLine {
  tenantId: string | null;
  month: string;
  comparedAt: number;
}
interface AccountTask {
  tenantId: string | null;
  open: boolean;
  /** The month it names. */
  month: string | null;
  /** That month has a line, or none is named. Else somebody else asked for the task, and ends it. */
  ours: boolean;
  lastAt: number;
}
interface Standing {
  /** The latest month first. */
  wrong: WrongLine[];
  /** Open ones, and those that a person ended. */
  tasks: AccountTask[];
}

const millisOf = (value: Date | string): number => new Date(value).getTime();

/** The wrong lines and the tasks of these accounts, as they are now. */
async function readStanding(
  platform: ManagedPlatform,
  externalIds: readonly string[],
): Promise<Map<string, Standing>> {
  const db = authDb('admin');
  const [lines, tasks] = await Promise.all([
    db.query<{
      external_id: string;
      tenant_id: string | null;
      month: string;
      compared_at: Date | string;
    }>(
      `select external_id, tenant_id::text as tenant_id, month, compared_at
         from platform.ads_invoice_lines
        where platform = $1::text and external_id = any($2::text[]) and ok = false
        order by month desc`,
      [platform, externalIds],
    ),
    db.query<{
      subject: string;
      tenant_id: string | null;
      state: string;
      month: string | null;
      ours: boolean;
      last_at: Date | string;
    }>(
      `select t.subject, t.tenant_id::text as tenant_id, t.state, t.params ->> 'month' as month,
              (t.params ->> 'month' is null or exists (
                select 1 from platform.ads_invoice_lines l
                 where l.platform = t.platform and l.month = t.params ->> 'month'
                   and l.external_id = t.subject)) as ours, t.last_at
         from platform.ads_tasks t
        where t.platform = $1::text and t.code = $3::text and t.subject = any($2::text[])
          and (t.state = 'open' or t.done_by is not null)`,
      [platform, externalIds, MISMATCH],
    ),
  ]);
  const standing = new Map<string, Standing>(
    externalIds.map((id) => [id, { wrong: [], tasks: [] }]),
  );
  for (const row of lines) {
    standing.get(row.external_id)?.wrong.push({
      tenantId: row.tenant_id,
      month: row.month,
      comparedAt: millisOf(row.compared_at),
    });
  }
  for (const row of tasks) {
    standing.get(row.subject)?.tasks.push({
      tenantId: row.tenant_id,
      open: row.state === 'open',
      month: row.month,
      ours: row.ours,
      lastAt: millisOf(row.last_at),
    });
  }
  return standing;
}

/** `month`: the task is asked for with it; null: the open one ends. */
interface TaskStep {
  tenantId: string | null;
  month: string | null;
}

/**
 * What the tasks of one account need. `fresh` is the line that was just compared and is wrong: it asks
 * for the task each time, and names its month unless the open task waits for a month without a line. A
 * line that was wrong before asks only when nobody was told of it: neither is the task open, nor did a
 * person end it since that line was compared.
 */
function taskSteps({ wrong, tasks }: Standing, fresh: TaskStep | undefined): TaskStep[] {
  const open = tasks.filter((task) => task.open);
  const tenants = new Set([...wrong, ...open].map((one) => one.tenantId));
  return [...tenants].flatMap((tenantId): TaskStep[] => {
    const lines = wrong.filter((line) => line.tenantId === tenantId);
    const task = open.find((one) => one.tenantId === tenantId);
    const named = (month: string | null) => lines.some((line) => line.month === month);
    if (fresh?.tenantId === tenantId && named(fresh.month)) {
      // A task for a month that has no line keeps that month, which is still open: with the month of
      // this line it would end when this line fits.
      const kept = task && !task.ours && MONTH.test(task.month ?? '') ? task.month : null;
      return [kept === null ? fresh : { tenantId, month: kept }];
    }
    if (task) {
      if (named(task.month) || !task.ours) return [];
      return [{ tenantId, month: lines[0]?.month ?? null }];
    }
    const ended = tasks.filter((one) => !one.open && one.tenantId === tenantId);
    const untold = lines.find((line) => !ended.some((one) => one.lastAt >= line.comparedAt));
    return untold ? [{ tenantId, month: untold.month }] : [];
  });
}

/** The customer is gone, and its lines and tasks with it. */
const isTenantGone = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === 'TENANT_NOT_FOUND';

/**
 * Puts and ends the tasks of these accounts, and looks again at each one it changed until nothing is
 * left to do: a line that somebody else stored in between would lose its alarm otherwise. A task that
 * fails does not keep the others back; the first failure is thrown at the end.
 */
async function settleTasks(
  platform: ManagedPlatform,
  externalIds: readonly string[],
  fresh: ReadonlyMap<string, TaskStep>,
  now: string,
): Promise<void> {
  const failures: unknown[] = [];
  let left = externalIds;
  for (let first = true; left.length > 0; first = false) {
    const standing = await readStanding(platform, left);
    const changed: string[] = [];
    await mapLimit(left, AT_ONCE, async (subject) => {
      const steps = taskSteps(
        standing.get(subject) ?? { wrong: [], tasks: [] },
        first ? fresh.get(subject) : undefined,
      );
      try {
        for (const { tenantId, month } of steps) {
          const task = { tenantId, platform, code: MISMATCH, subject, now } as const;
          if (month === null) await endAdsTask({ ...task, how: null });
          else await putAdsTask({ ...task, params: { month } });
        }
      } catch (error) {
        if (!isTenantGone(error)) {
          failures.push(error);
          return;
        }
      }
      if (steps.length > 0) changed.push(subject);
    });
    left = changed;
  }
  if (failures.length > 0) throw failures[0];
}

// ---------- what staff do ----------

/**
 * Stores and compares the lines of one month, 500 at most and each account once, and answers each for
 * itself in their order. A line replaces the one that was there: its version goes up and what staff
 * accepted of it is open again. After the lines the tasks of their accounts are put or ended.
 */
export async function compareInvoices(
  source: InvoiceSource,
  input: {
    platform: ManagedPlatform;
    month: string;
    lines: readonly InvoiceLine[];
    /** The staff user. */
    setBy: string;
    /** The decision clock. */
    now: string;
  },
): Promise<InvoiceAnswer[]> {
  const { platform, month, lines, setBy } = input;
  checkCall(platform, month, setBy);
  const now = instant(input.now);
  if (lines.length > INVOICE_LINES_MAX) throw new RangeError('invoices: at most 500 lines');
  if (new Set(lines.map((line) => line.externalId)).size !== lines.length) {
    throw new RangeError('invoices: an account stands twice');
  }

  const ids = lines.map((line) => line.externalId).filter((id) => EXTERNAL_ID.test(id));
  const tenants = await tenantsOf(authDb('admin'), platform, ids);
  const touched: string[] = [];
  const fresh = new Map<string, TaskStep>();
  const failures: unknown[] = [];
  const answers = await mapLimit(lines, AT_ONCE, async (line): Promise<InvoiceAnswer> => {
    const { externalId } = line;
    const tenantId = tenants.get(externalId);
    if (tenantId === undefined) return { externalId, answer: 'unknown', verdict: null };
    if (!holds(line)) return { externalId, answer: 'refused', verdict: null };
    touched.push(externalId);
    try {
      const figures = await figuresOf(source, tenantId, platform, month, externalId);
      const stored = await storeLine(line, figures, { platform, month, setBy, now });
      if (stored === null) return { externalId, answer: 'conflict', verdict: null };
      if (!stored.verdict.ok) fresh.set(externalId, { tenantId: stored.tenantId, month });
      return { externalId, answer: 'stored', verdict: stored.verdict };
    } catch (error) {
      // Thrown below, so this answer reaches nobody.
      failures.push(error);
      return { externalId, answer: 'refused', verdict: null };
    }
  });
  // Also when a line could not be written: those that were must not stay without their alarm.
  await settleTasks(platform, touched, fresh, now);
  if (failures.length > 0) throw failures[0];
  return answers;
}

/**
 * Staff accept the tax rate of one line as it stands: the next lines of the account are measured against
 * it, and `tax_unusual` is no longer held against this one. Every other difference stays. False, and
 * nothing is written: there is no such line in this version, or it has no rate (nothing invoiced, or
 * more tax than was invoiced). The note is stored with the line and goes nowhere else.
 */
export async function acceptTax(input: {
  platform: ManagedPlatform;
  month: string;
  externalId: string;
  version: number;
  /** The staff user. */
  by: string;
  note: string;
  now: string;
}): Promise<boolean> {
  const { platform, month, externalId, version, by, note } = input;
  checkCall(platform, month, by);
  const now = instant(input.now);
  // Checked here: the message of the table's check would hold the whole row, and with it the note.
  if (note.trim() === '' || [...note].length > NOTE_MAX || note.includes('\0')) {
    throw new RangeError('invoices: a note has 1 to 500 characters');
  }
  if (!EXTERNAL_ID.test(externalId) || !Number.isSafeInteger(version)) return false;
  const TAX: InvoiceWhy = 'tax_unusual';
  const accepted = await authDb('admin').query(
    `update platform.ads_invoice_lines
        set accepted_by = $5::uuid, accepted_at = $6::text::timestamptz, accepted_note = $7::text,
            why = array_remove(why, $8::text),
            ok = case when compared_at is not null then cardinality(array_remove(why, $8::text)) = 0 end,
            version = version + 1
      where platform = $1::text and month = $2::text and external_id = $3::text
        and version::bigint = $4::bigint and invoiced_minor > 0 and tax_minor <= invoiced_minor
     returning version`,
    [platform, month, externalId, version, by, now, note, TAX],
  );
  if (accepted.length === 0) return false;
  await settleTasks(platform, [externalId], new Map(), now);
  return true;
}
