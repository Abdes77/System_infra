// KL1 (step T18LS10; autobuild/SPEC.md "KPIs of this track"; docs/design/part-18.md D5, section 9): the
// monthly balances equal the sums of the posted lines after random postings and reversals, 50 at a
// time, over three legal entities (two of the Swedish pack, one of the American; one starts its year
// in July) and two fiscal years of each.
//
// The entries are drawn from a fixed seed, which the file prints. The test keeps its own books in a
// plain map, from the lines it drew: what is stored is compared with that map and by `verifyBalances`.
// In every round some attempts are wrong on purpose (an entry that does not balance, a command that
// was used, an entry reversed twice, both one after the other and at once): they are refused, count
// as no operation, and leave nothing.
//
// Everything runs on the pool the product uses. Without `KL_RUN` the same generator makes 150
// operations; only the full size is a reading of KL1:
//   node autobuild/steps/t18l-checks.mjs kl KL1
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { verifyBalances } from '../../src/ledger/balances.ts';
import { reverseEntry } from '../../src/ledger/reverse.ts';
import {
  type DraftLine,
  draft,
  issue,
  issuesOf,
  type LedgerWorld,
  ledgerWorld,
  money,
  openBooks,
  post,
  randomFrom,
  sql,
} from './support.ts';

vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.KL_RUN === '1';
const OPERATIONS = FULL ? 2_000 : 150;
const AT_ONCE = 50;
const SEED = 1_810;
const ACCOUNTS = 12;

const tenants: TestTenant[] = [];
let w: LedgerWorld;
beforeAll(async () => {
  w = await ledgerWorld(tenants);
}, 120_000);
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
}, 300_000);

interface Line {
  account: string;
  debit: number;
  credit: number;
}
interface Company {
  entity: string;
  account(number: string): string;
  currency: string;
  /** The accounts its entries use. */
  accounts: string[];
  /** The first day of its two fiscal years, and the month they start in. */
  from: string;
  startMonth: number;
}
interface Entry {
  /** Its place among the entries drawn: what a later round picks from has the seed's order. */
  at: number;
  id: string;
  company: Company;
  day: string;
  lines: Line[];
}

/** The companies of the test, with the first active accounts of their charts. */
async function companies(): Promise<Company[]> {
  const plans = [
    { country: 'SE', currency: 'SEK', startMonth: 1, from: '2025-01-01' },
    { country: 'SE', currency: 'SEK', startMonth: 7, from: '2024-07-01' },
    { country: 'US', currency: 'USD', startMonth: 1, from: '2025-01-01' },
  ];
  const out: Company[] = [];
  for (const plan of plans) {
    const books = await openBooks(w, plan);
    const rows = await sql<{ id: string }>(
      w,
      `select a.id::text from tenant.rt_ledger_account a
         join tenant.country_pack_entities p on p.pack_id = a.pack_id
        where p.legal_entity_id = $1::uuid and a.active and a.deleted_at is null
        order by a.number limit $2::int`,
      [books.entity, ACCOUNTS],
    );
    expect(rows).toHaveLength(ACCOUNTS);
    out.push({ ...books, ...plan, accounts: rows.map((r) => r.id) });
  }
  return out;
}

const DAY_MS = 86_400_000;
/** The fiscal year of `day`, named after the year it ends in. */
const yearOf = (company: Company, day: string) =>
  Number(day.slice(0, 4)) +
  (company.startMonth > 1 && Number(day.slice(5, 7)) >= company.startMonth ? 1 : 0);

it(`the balances equal the lines after ${OPERATIONS} postings and reversals`, async () => {
  process.stdout.write(`KL1 seed: ${SEED}\n`);
  const random = randomFrom(SEED);
  const pick = <T>(list: readonly T[]): T => list[random(list.length)] as T;
  const all = await companies();

  // ---------- the books of the test ----------
  /** Debit and credit by entity, account and first day of the month. */
  const own = new Map<string, [number, number]>();
  /** How many entries each entity has in each fiscal year. */
  const series = new Map<string, number>();
  const book = ({ company, day, lines }: Entry) => {
    for (const { account, debit, credit } of lines) {
      const key = `${company.entity} ${account} ${day.slice(0, 7)}-01`;
      const [d, c] = own.get(key) ?? [0, 0];
      own.set(key, [d + debit, c + credit]);
    }
    const year = `${company.entity} ${yearOf(company, day)}`;
    series.set(year, (series.get(year) ?? 0) + 1);
  };

  // ---------- the generator ----------
  const dayOf = (company: Company) =>
    new Date(Date.parse(company.from) + random(729) * DAY_MS).toISOString().slice(0, 10);
  /** `total` cut into `parts` amounts of at least 1. */
  const cut = (total: number, parts: number): number[] => {
    const out: number[] = [];
    let left = total;
    for (let rest = parts - 1; rest > 0; rest--) {
      const amount = 1 + random(Math.floor((left - rest) / rest) || 1);
      out.push(amount);
      left -= amount;
    }
    return [...out, left];
  };
  let entries = 0;
  const drawn = (): Omit<Entry, 'id'> => {
    const company = pick(all);
    // Now and then an amount far above a 32-bit number.
    const total = 10 + random(random(20) === 0 ? 1_000_000_000_000 : 1_000_000);
    const side = (of: 'debit' | 'credit') =>
      cut(total, 1 + random(4)).map((amount) => ({
        ...{ account: pick(company.accounts), debit: 0, credit: 0 },
        [of]: amount,
      }));
    entries += 1;
    return {
      at: entries,
      company,
      day: dayOf(company),
      lines: [...side('debit'), ...side('credit')],
    };
  };
  const drafted = ({ company, day, lines }: Omit<Entry, 'id'>) =>
    draft(
      w,
      company,
      lines.map(
        ({ account, debit, credit }): DraftLine => ({
          account,
          ...(debit ? { debit: money(debit, company.currency) } : {}),
          ...(credit ? { credit: money(credit, company.currency) } : {}),
        }),
      ),
      { entry_date: day },
    );

  // ---------- the operations ----------
  /** Posted and not reversed, by rounds that are over. */
  const open: Entry[] = [];
  const reversed: Entry[] = [];
  const commands: string[] = [];
  const refusedDrafts: string[] = [];
  let done = 0;
  let refused = 0;

  const posting = async (plan: Omit<Entry, 'id'>) => {
    const { id } = await drafted(plan);
    const command = newId();
    await post(w.ctx, id, command);
    commands.push(command);
    open.push({ ...plan, id });
    book({ ...plan, id });
    done += 1;
  };
  const booked = (entry: Entry, day: string) => {
    const lines = entry.lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit }));
    book({ ...entry, day, lines });
    reversed.push(entry);
    done += 1;
  };
  const reversal = async (entry: Entry, day: string | undefined) => {
    const commandId = newId();
    await reverseEntry(w.ctx, { id: entry.id, commandId, ...(day ? { date: day } : {}) });
    commands.push(commandId);
    booked(entry, day ?? entry.day);
  };
  /** Refused: the last credit is one too much. */
  const unbalanced = async (plan: Omit<Entry, 'id'>) => {
    const lines = plan.lines.map((l, i) =>
      i === plan.lines.length - 1 ? { ...l, credit: l.credit + 1 } : l,
    );
    const { id } = await drafted({ ...plan, lines });
    expect(await issuesOf(post(w.ctx, id))).toEqual(issue('lines', 'unbalanced'));
    refusedDrafts.push(id);
    refused += 1;
  };
  const usedCommand = async (plan: Omit<Entry, 'id'>, command: string) => {
    const { id } = await drafted(plan);
    expect(await issuesOf(post(w.ctx, id, command))).toEqual(issue('commandId', 'key_reused'));
    refusedDrafts.push(id);
    refused += 1;
  };
  const again = async (entry: Entry, commandId: string) => {
    expect(await issuesOf(reverseEntry(w.ctx, { id: entry.id, commandId }))).toEqual(
      issue('id', 'already_reversed'),
    );
    refused += 1;
  };
  /** Two reversals of one entry at the same moment: one of them is refused. */
  const twice = async (entry: Entry) => {
    const ids = [newId(), newId()];
    const answers = await Promise.allSettled(
      ids.map((commandId) => reverseEntry(w.ctx, { id: entry.id, commandId })),
    );
    const good = answers.findIndex((a) => a.status === 'fulfilled');
    const bad = answers[1 - good] as PromiseRejectedResult;
    expect(answers.map((a) => a.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await issuesOf(Promise.reject(bad.reason))).toEqual(issue('id', 'already_reversed'));
    commands.push(ids[good] as string);
    booked(entry, entry.day);
    refused += 1;
  };

  while (done < OPERATIONS) {
    const free = [...open];
    open.length = 0;
    const take = () => free.splice(random(free.length), 1)[0] as Entry;
    const known = [...commands];
    const over = [...reversed];
    const run: (() => Promise<void>)[] = [];
    // Three attempts of a round are wrong, and `twice` is an operation and a refusal.
    if (over.length > 0) {
      const [entry, command, plan] = [pick(over), pick(known), drawn()];
      run.push(
        () => again(entry, newId()),
        () => usedCommand(plan, command),
      );
    }
    const wrong = drawn();
    run.push(() => unbalanced(wrong));
    const good = Math.min(AT_ONCE - run.length - 1, OPERATIONS - done);
    for (let i = 0; i < good; i++) {
      if (free.length > 0 && random(3) === 0) {
        const entry = take();
        if (i === 0) run.push(() => twice(entry));
        else {
          const day = random(2) === 0 ? dayOf(entry.company) : undefined;
          run.push(() => reversal(entry, day));
        }
      } else {
        const plan = drawn();
        run.push(() => posting(plan));
      }
    }
    // In an order that the seed decides.
    for (let i = run.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [run[i], run[j]] = [run[j] as () => Promise<void>, run[i] as () => Promise<void>];
    }
    await Promise.all(run.map((one) => one()));
    open.push(...free);
    for (const list of [open, reversed]) list.sort((a, b) => a.at - b.at);
  }

  // ---------- what is stored ----------
  const stored = await sql<{ key: string; debit: string; credit: string }>(
    w,
    `select concat_ws(' ', legal_entity_id, account_id, month) as key, debit::text, credit::text
       from tenant.ledger_balances`,
  );
  const wrong = await verifyBalances(w.db);
  expect(wrong).toEqual([]);
  const ours = new Map([...own].map(([key, [d, c]]) => [key, `${d} ${c}`]));
  const theirs = new Map(stored.map((r) => [r.key, `${r.debit} ${r.credit}`]));
  const differing = [...new Set([...ours.keys(), ...theirs.keys()])].filter(
    (key) => ours.get(key) !== theirs.get(key),
  );
  expect(differing).toEqual([]);

  for (const { entity } of all) {
    const mine = stored.filter((r) => r.key.startsWith(entity));
    const sum = (side: 'debit' | 'credit') => mine.reduce((n, r) => n + BigInt(r[side]), 0n);
    expect(sum('debit')).toBeGreaterThan(0n);
    expect(sum('debit')).toBe(sum('credit'));
  }

  // Every number once and none missing: what was refused left no gap and no entry.
  const numbers = await sql<{ entity: string; number: string }>(
    w,
    `select legal_entity_id::text as entity, number from tenant.rt_ledger_entry
      where number is not null order by number`,
  );
  const wanted = [...series].flatMap(([key, n]) => {
    const [entity, year] = key.split(' ');
    return Array.from(
      { length: n },
      (_, i) => `${entity} JE-${year}-${String(i + 1).padStart(6, '0')}`,
    );
  });
  expect(numbers.map((r) => `${r.entity} ${r.number}`).sort()).toEqual(wanted.sort());
  expect(numbers).toHaveLength(done);

  const drafts = await sql<{ id: string }>(
    w,
    `select e.id::text from tenant.rt_ledger_entry e
      where e.status = 'draft' and e.version = 1 and e.number is null
        and not exists (select from tenant.rt_ledger_line l
                         where l.entry_id = e.id and (l.posted or l.version > 1))`,
  );
  expect(drafts.map((r) => r.id).sort()).toEqual(refusedDrafts.sort());
  const logged = await sql<{ id: string }>(
    w,
    'select command_id::text as id from tenant.command_log',
  );
  expect(logged.map((r) => r.id).sort()).toEqual(commands.sort());
  const [state] = await sql<{ reversed: number; reversals: number }>(
    w,
    `select count(*) filter (where status = 'reversed')::int as reversed,
            count(*) filter (where kind = 'reversal')::int as reversals from tenant.rt_ledger_entry`,
  );
  expect(state).toEqual({ reversed: reversed.length, reversals: reversed.length });
  expect(reversed.length).toBeGreaterThan(OPERATIONS / 10);
  expect(refused).toBeGreaterThan(OPERATIONS / 50);

  const years = Math.min(
    ...all.map(({ entity }) => [...series.keys()].filter((key) => key.startsWith(entity)).length),
  );
  const differences = wrong.length + differing.length;
  process.stdout.write(
    `KL1${FULL ? '' : ' small'}: ${done} operations, ${all.length} entities, ${years} years, ` +
      `${differences} differences\n`,
  );
  process.stdout.write(`KL1 extra: ${reversed.length} reversals, ${refused} refused on purpose\n`);
}, 1_000_000);
