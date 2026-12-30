// The fake tax provider: what tests, local work and track T15U use instead of Stripe Tax (the build
// never calls Stripe). Deterministic figures from the invented fixture `fixtures/tax-provider-fake.json`
// (no tax data), no network, nothing logged.
//
// Its state lives in files every process of a machine shares, like the e-mail fake: T15U calculates in
// a request and records in a worker job. The store is `opts.dir`, else FAKE_TAX_DIR, else
// `.tmp/tax-provider`, with a folder per account:
//
//   <store>/switches.json               optional, `{ "unavailable": true }` or `{ "unavailable_n": 2 }`
//   <store>/.switches-used/             one marker per failure `unavailable_n` caused (exclusive create)
//   <store>/<account>/calc/<id>.json    a calculation: its lines (reference, amount, tax) and expiry
//   <store>/<account>/refs/<sha256>     a used reference: the whole transaction, claimed by `link`
//   <store>/<account>/tx/<id>.json      the same transaction, linked from its reference marker
//
// Every file is written whole under a temporary name, then renamed or linked into place, so a reader
// never opens half a file. A reference is claimed with an exclusive hard link of the whole transaction
// (as `claimKey` in email-provider.ts does), so two processes never record one reference twice.
//
// Every method runs, in this order: the input checks of tax-provider.ts (a bad input is `rejected`
// and changes nothing), then the switches, then the work. A store that cannot be read or written
// answers `unavailable` (`fake_store_failed`). A failure's detail starts with a stable word and never
// holds an address, an account or a reference.
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { roundHalfAway } from '@erp/money';
import fixtureJson from './fixtures/tax-provider-fake.json' with { type: 'json' };
import {
  normalizeTaxRate,
  reversedLineTax,
  type TaxBreakdownEntry,
  type TaxCalcAnswer,
  type TaxCalcLine,
  type TaxCalcRequest,
  type TaxProvider,
  type TaxProviderFailure,
  type TaxTransactionAnswer,
  taxAccountProblem,
  taxPostedOn,
  taxRecordProblem,
  taxRequestProblem,
  taxReverseProblem,
} from './tax-provider.ts';

export interface FakeTaxSwitches {
  unavailable: boolean;
  unavailable_n: number;
}

export interface FakeTaxProvider extends TaxProvider {
  provider: 'fake';
  switches: FakeTaxSwitches;
}

type FixtureJurisdiction = { name: string; rate: string };
type FixturePrefix = {
  county?: FixtureJurisdiction;
  city?: FixtureJurisdiction;
  district?: FixtureJurisdiction;
};
type FixtureState = { name: string; rate: string; prefixes: Record<string, FixturePrefix> };
interface FakeTaxFixture {
  invented: boolean;
  note: string;
  states: Record<string, FixtureState>;
  accounts: Record<string, string[]>;
  default: string[];
  exemptTaxCodes: string[];
}

/** The product tax code Stripe calls nontaxable. */
const NONTAXABLE_CODE = 'txcd_00000000';
/** The postal code the fake treats as an address it cannot place. */
const INVALID_POSTAL_CODE = '00000';
/** Stripe refuses a tax date more than 31 days before or after today. */
const TAX_DATE_WINDOW_DAYS = 31;
/** Stripe keeps a calculation 90 days; after that it cannot become a transaction. */
const CALCULATION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_SCALE = 1_000_000n;
const CALCULATION_ID = /^taxcalc_fake_[0-9a-f]{32}$/;
const TRANSACTION_ID = /^tax_fake_[0-9a-f]{32}$/;
const LEVELS = ['county', 'city', 'district'] as const;

type Jurisdiction = {
  level: TaxBreakdownEntry['level'];
  name: string;
  rate: string;
  scaled: bigint;
};

/** A fixture rate as its normalized text and as an integer of millionths of a percent. */
function rateOf(text: string): { rate: string; scaled: bigint } {
  const rate = normalizeTaxRate(text);
  if (rate === null) throw new Error('tax fake: the fixture holds a rate that is no percent text');
  const [whole = '0', fraction = ''] = rate.split('.');
  return { rate, scaled: BigInt(whole) * RATE_SCALE + BigInt(fraction.padEnd(6, '0')) };
}

const FIXTURE = fixtureJson as FakeTaxFixture;
const EXEMPT_CODES = new Set(FIXTURE.exemptTaxCodes);
if (!FIXTURE.invented || EXEMPT_CODES.has(NONTAXABLE_CODE)) {
  throw new Error('tax fake: the fixture must be invented and must not list txcd_00000000');
}
// Every rate is checked once, at load: a bad fixture stops the process, never a calculation.
for (const state of Object.values(FIXTURE.states)) {
  rateOf(state.rate);
  for (const prefix of Object.values(state.prefixes)) {
    for (const level of LEVELS) if (prefix[level]) rateOf(prefix[level].rate);
  }
}

/** The jurisdictions of an address: the state, then county, city and district of its longest prefix. */
function jurisdictionsOf(state: FixtureState, postalCode: string): Jurisdiction[] {
  const out: Jurisdiction[] = [{ level: 'state', name: state.name, ...rateOf(state.rate) }];
  let best = '';
  for (const prefix of Object.keys(state.prefixes)) {
    if (postalCode.startsWith(prefix) && prefix.length > best.length) best = prefix;
  }
  const local = best === '' ? undefined : state.prefixes[best];
  if (!local) return out;
  for (const level of LEVELS) {
    const j = local[level];
    if (j) out.push({ level, name: j.name, ...rateOf(j.rate) });
  }
  return out;
}

/** The fixture state an account collects tax in, or null. */
function collectedState(account: string, country: string, region: string): FixtureState | null {
  if (country !== 'US' || !Object.hasOwn(FIXTURE.states, region)) return null;
  const states =
    (Object.hasOwn(FIXTURE.accounts, account) && FIXTURE.accounts[account]) || FIXTURE.default;
  return states.includes(region) ? (FIXTURE.states[region] ?? null) : null;
}

// ---------- the store ----------

type StoredLine = { reference: string; amount: number; tax: number };
type StoredCalculation = {
  id: string;
  expiresAt: string;
  /** Absent in a store written before a recording had a day. */
  taxDate?: string;
  lines: StoredLine[];
};
type StoredRecord = {
  id: string;
  kind: 'record';
  reference: string;
  calculationId: string;
  /** The day whose period it counts in: the one asked for when Stripe would take it, else today. */
  postedOn: string;
  lines: StoredLine[];
};
type StoredReversal = {
  id: string;
  kind: 'reversal';
  reference: string;
  original: string;
  /** The requested lines as given, `null` for a full reversal: what a repeat must match. */
  requested: { reference: string; amount: number }[] | null;
  /** Always the day of the call, as at Stripe. */
  postedOn: string;
  lines: StoredLine[];
};
type StoredTransaction = StoredRecord | StoredReversal;

/** An error of the file system or of a file that is no JSON: the store failed, not the code. */
function isStoreError(error: unknown): boolean {
  return (
    error instanceof SyntaxError ||
    (error instanceof Error && typeof (error as NodeJS.ErrnoException).code === 'string')
  );
}

function isCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}

const hex = (): string => randomUUID().replaceAll('-', '');
const referenceName = (reference: string): string =>
  createHash('sha256').update(reference, 'utf8').digest('hex');

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch (error) {
    if (isCode(error, 'ENOENT')) return null;
    throw error;
  }
}

/** Writes `value` whole into `dir` under a temporary name no reader opens; returns its path. */
async function temporaryFile(dir: string, value: unknown): Promise<string> {
  await mkdir(dir, { recursive: true });
  const temporary = join(dir, `.${hex()}.tmp`);
  await writeFile(temporary, JSON.stringify(value), 'utf8');
  return temporary;
}

/** Links `file` into `dir` under `name`; one that is there already stays. */
async function place(file: string, dir: string, name: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  try {
    await link(file, join(dir, name));
  } catch (error) {
    if (!isCode(error, 'EEXIST')) throw error;
  }
}

/**
 * Claims `reference` under the account for the whole transaction in `temporary`: an exclusive hard
 * link, which fails when the reference is used, so two processes never claim it both. Null after
 * the claim; otherwise the earlier transaction.
 */
async function claimReference(
  accountDir: string,
  reference: string,
  temporary: string,
): Promise<StoredTransaction | null> {
  const refs = join(accountDir, 'refs');
  await mkdir(refs, { recursive: true });
  const file = join(refs, referenceName(reference));
  try {
    await link(temporary, file);
    return null;
  } catch (error) {
    if (!isCode(error, 'EEXIST')) throw error;
  }
  return JSON.parse(await readFile(file, 'utf8')) as StoredTransaction;
}

/**
 * The amount already reversed of each line of `transactionId`, from the reversal markers; a line any
 * reversal named is in the map, even at 0.
 */
async function reversedSoFar(accountDir: string, transactionId: string) {
  const refs = join(accountDir, 'refs');
  const out = new Map<string, number>();
  let names: string[];
  try {
    names = await readdir(refs);
  } catch (error) {
    if (isCode(error, 'ENOENT')) return out;
    throw error;
  }
  for (const name of names) {
    if (name.startsWith('.')) continue;
    const marker = await readJson<StoredTransaction>(join(refs, name));
    if (marker?.kind !== 'reversal' || marker.original !== transactionId) continue;
    for (const line of marker.lines) {
      out.set(line.reference, (out.get(line.reference) ?? 0) + line.amount);
    }
  }
  return out;
}

const SWITCH_FILE = 'switches.json';
const SWITCH_MARKERS = '.switches-used';

/**
 * Whether the folder's switches.json makes this call fail. `unavailable_n` is consumed crash-safely:
 * each failure claims one marker `<version>-<i>` by an exclusive create, where the version names this
 * writing of the file (inode, size, time), so a file written again counts anew.
 */
async function folderSwitchDown(dir: string): Promise<boolean> {
  let text: string;
  let version: string;
  try {
    const handle = await open(join(dir, SWITCH_FILE), 'r');
    try {
      const info = await handle.stat();
      version = `${info.ino}-${info.size}-${info.mtimeMs}`;
      text = await handle.readFile('utf8');
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (isCode(error, 'ENOENT')) return false;
    throw error;
  }
  const switches = JSON.parse(text) as Partial<FakeTaxSwitches> | null;
  if (switches?.unavailable === true) return true;
  const n = switches?.unavailable_n;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n <= 0) return false;
  const markers = join(dir, SWITCH_MARKERS);
  await mkdir(markers, { recursive: true });
  const stem = createHash('sha256').update(version, 'utf8').digest('hex').slice(0, 32);
  for (let i = 0; i < n; i++) {
    try {
      await writeFile(join(markers, `${stem}-${i}`), '', { flag: 'wx' });
      return true;
    } catch (error) {
      if (!isCode(error, 'EEXIST')) throw error;
    }
  }
  return false;
}

// ---------- answers ----------

function failure(kind: TaxProviderFailure['kind'], detail: string): TaxProviderFailure {
  return { ok: false, kind, detail };
}

const UNAVAILABLE = (): TaxProviderFailure =>
  failure('unavailable', 'fake_unavailable: the fake tax provider is switched off');
const STORE_FAILED = (): TaxProviderFailure =>
  failure('unavailable', 'fake_store_failed: the fake tax store cannot be read or written');
const REFERENCE_REUSED = (): TaxProviderFailure =>
  failure('rejected', 'reference_reused: the reference was used for another request');

/** The tax of `amount` at a rate of `scaled` millionths of a percent, an exact half away from zero. */
function taxAt(amount: number, scaled: bigint): bigint {
  return roundHalfAway(BigInt(amount) * scaled, 100n * RATE_SCALE);
}

function calculateLines(
  req: TaxCalcRequest,
  region: string,
  jurisdictions: Jurisdiction[],
): { lines: TaxCalcLine[]; total: bigint } {
  let total = 0n;
  const lines = req.lines.map((line) => {
    const reason = req.customer.exempt
      ? 'customer_exempt'
      : line.taxCode === NONTAXABLE_CODE
        ? 'not_subject_to_tax'
        : EXEMPT_CODES.has(line.taxCode)
          ? 'product_exempt'
          : null;
    let lineTax = 0n;
    const breakdown = jurisdictions.map((j): TaxBreakdownEntry => {
      const tax = reason === null ? taxAt(line.amount, j.scaled) : 0n;
      lineTax += tax;
      return {
        level: j.level,
        country: 'US',
        region,
        name: j.name,
        code: null,
        rate: reason === null ? j.rate : '0',
        taxable: reason === null ? line.amount : 0,
        tax: Number(tax),
        reason: reason ?? 'standard_rated',
      };
    });
    total += lineTax;
    return { reference: line.reference, tax: Number(lineTax), breakdown };
  });
  return { lines, total };
}

const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** Days from the UTC day of `now` to `taxDate` (a checked YYYY-MM-DD). */
function daysFromToday(taxDate: string, now: Date): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((Date.parse(`${taxDate}T00:00:00Z`) - today) / DAY_MS);
}

/** The fake driver over a file store; see the head of this file. */
export function fakeTaxProvider(opts?: {
  dir?: string;
  now?: () => Date;
  switches?: Partial<FakeTaxSwitches>;
}): FakeTaxProvider {
  const now = opts?.now ?? (() => new Date());
  const storeDir = (): string => opts?.dir || process.env.FAKE_TAX_DIR || '.tmp/tax-provider';
  const switches: FakeTaxSwitches = {
    unavailable: opts?.switches?.unavailable ?? false,
    unavailable_n: opts?.switches?.unavailable_n ?? 0,
  };

  /** The switches, then the work; a failing store answers `unavailable`. */
  async function guarded<T>(work: (dir: string) => Promise<T>): Promise<T | TaxProviderFailure> {
    if (switches.unavailable) return UNAVAILABLE();
    if (switches.unavailable_n > 0) {
      switches.unavailable_n -= 1;
      return UNAVAILABLE();
    }
    const dir = storeDir();
    try {
      if (await folderSwitchDown(dir)) return UNAVAILABLE();
      return await work(dir);
    } catch (error) {
      if (isStoreError(error)) return STORE_FAILED();
      throw error;
    }
  }

  /** A repeated reference: the earlier transaction again when `same`, else `reference_reused`. */
  async function repeat(
    accountDir: string,
    earlier: StoredTransaction,
    same: boolean,
  ): Promise<TaxTransactionAnswer> {
    if (!same) return REFERENCE_REUSED();
    // A process stopped between its claim and placing the transaction left the marker alone.
    await place(
      join(accountDir, 'refs', referenceName(earlier.reference)),
      join(accountDir, 'tx'),
      `${earlier.id}.json`,
    );
    return { ok: true, transactionId: earlier.id };
  }

  /** Claims the reference of `tx` and places it; the earlier transaction when the claim was lost. */
  async function commit(
    accountDir: string,
    tx: StoredTransaction,
    sameAs: (earlier: StoredTransaction) => boolean,
  ): Promise<TaxTransactionAnswer> {
    const temporary = await temporaryFile(join(accountDir, 'tx'), tx);
    try {
      const earlier = await claimReference(accountDir, tx.reference, temporary);
      if (earlier) return await repeat(accountDir, earlier, sameAs(earlier));
      await place(
        join(accountDir, 'refs', referenceName(tx.reference)),
        join(accountDir, 'tx'),
        `${tx.id}.json`,
      );
      return { ok: true, transactionId: tx.id };
    } finally {
      await rm(temporary, { force: true });
    }
  }

  return {
    provider: 'fake',
    switches,

    async calculate(account, req): Promise<TaxCalcAnswer> {
      const problem = taxAccountProblem(account) ?? taxRequestProblem(req);
      if (problem) return problem;
      return guarded(async (dir) => {
        const { customer } = req;
        if (customer.postalCode === INVALID_POSTAL_CODE) {
          return failure('invalid_address', 'address_invalid: the address cannot be placed');
        }
        if (Math.abs(daysFromToday(req.taxDate, now())) > TAX_DATE_WINDOW_DAYS) {
          return failure(
            'rejected',
            `tax_date_window: taxDate must be within ${TAX_DATE_WINDOW_DAYS} days of today`,
          );
        }
        const state = collectedState(account, customer.country, customer.region);
        if (!state) {
          return failure(
            'not_registered',
            'not_collecting: the account does not collect tax where the customer is',
          );
        }
        const { lines, total } = calculateLines(
          req,
          customer.region,
          jurisdictionsOf(state, customer.postalCode),
        );
        if (total > BigInt(Number.MAX_SAFE_INTEGER)) {
          return failure('rejected', 'bad_input: the tax total is beyond a safe integer');
        }
        const id = `taxcalc_fake_${hex()}`;
        const expiresAt = new Date(now().getTime() + CALCULATION_DAYS * DAY_MS).toISOString();
        const stored: StoredCalculation = {
          id,
          expiresAt,
          taxDate: req.taxDate,
          lines: req.lines.map((line, i) => ({
            reference: line.reference,
            amount: line.amount,
            tax: lines[i]?.tax ?? 0,
          })),
        };
        const calcDir = join(dir, account, 'calc');
        await rename(await temporaryFile(calcDir, stored), join(calcDir, `${id}.json`));
        return { ok: true, calculationId: id, expiresAt, totalTax: Number(total), lines };
      });
    },

    async recordTransaction(account, r): Promise<TaxTransactionAnswer> {
      const problem = taxAccountProblem(account) ?? taxRecordProblem(r);
      if (problem) return problem;
      return guarded(async (dir) => {
        const accountDir = join(dir, account);
        const sameAs = (e: StoredTransaction) =>
          e.kind === 'record' && e.calculationId === r.calculationId;
        const earlier = await readJson<StoredTransaction>(
          join(accountDir, 'refs', referenceName(r.reference)),
        );
        if (earlier) return repeat(accountDir, earlier, sameAs(earlier));
        const calc = CALCULATION_ID.test(r.calculationId)
          ? await readJson<StoredCalculation>(join(accountDir, 'calc', `${r.calculationId}.json`))
          : null;
        if (!calc) {
          return failure('rejected', 'calculation_unknown: no such calculation for this account');
        }
        if (now().getTime() > Date.parse(calc.expiresAt)) {
          return failure('rejected', 'calculation_expired: the calculation has expired');
        }
        const today = dayOf(now());
        const day = taxPostedOn(r);
        const taken = day !== null && day >= (calc.taxDate ?? day) && day <= today;
        const tx: StoredRecord = {
          id: `tax_fake_${hex()}`,
          kind: 'record',
          reference: r.reference,
          calculationId: calc.id,
          postedOn: taken ? day : today,
          lines: calc.lines,
        };
        return commit(accountDir, tx, sameAs);
      });
    },

    async reverseTransaction(account, r): Promise<TaxTransactionAnswer> {
      const problem = taxAccountProblem(account) ?? taxReverseProblem(r);
      if (problem) return problem;
      return guarded(async (dir) => {
        const accountDir = join(dir, account);
        const requested = r.lines
          ? r.lines.map((line) => ({ reference: line.reference, amount: line.amount }))
          : null;
        const sameAs = (e: StoredTransaction) =>
          e.kind === 'reversal' &&
          e.original === r.transactionId &&
          JSON.stringify(e.requested) === JSON.stringify(requested);
        const earlier = await readJson<StoredTransaction>(
          join(accountDir, 'refs', referenceName(r.reference)),
        );
        if (earlier) return repeat(accountDir, earlier, sameAs(earlier));
        const original = TRANSACTION_ID.test(r.transactionId)
          ? await readJson<StoredTransaction>(join(accountDir, 'tx', `${r.transactionId}.json`))
          : null;
        if (!original) {
          return failure('rejected', 'transaction_unknown: no such transaction for this account');
        }
        if (original.kind === 'reversal') {
          return failure('rejected', 'transaction_is_reversal: a reversal cannot be reversed');
        }
        const reversed = await reversedSoFar(accountDir, original.id);
        let lines: StoredLine[];
        if (requested === null) {
          // Any earlier reversal counts, a full one of lines of amount 0 included.
          if (reversed.size > 0) {
            return failure(
              'rejected',
              'already_reversed: part of the transaction was reversed already',
            );
          }
          lines = original.lines.map((line) => ({ ...line }));
        } else {
          lines = [];
          for (const want of requested) {
            const line = original.lines.find((l) => l.reference === want.reference);
            if (!line) {
              return failure('rejected', 'line_unknown: a line is not part of the transaction');
            }
            if (want.amount > line.amount - (reversed.get(line.reference) ?? 0)) {
              return failure(
                'rejected',
                'amount_exceeds_line: a line amount is above what is left of it',
              );
            }
            lines.push({
              reference: line.reference,
              amount: want.amount,
              tax: reversedLineTax(line.tax, want.amount, line.amount),
            });
          }
        }
        const tx: StoredReversal = {
          id: `tax_fake_${hex()}`,
          kind: 'reversal',
          reference: r.reference,
          original: original.id,
          requested,
          postedOn: dayOf(now()),
          lines,
        };
        return commit(accountDir, tx, sameAs);
      });
    },
  };
}
