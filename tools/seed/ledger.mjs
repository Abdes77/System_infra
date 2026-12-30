// The demo books of acme (step T18LS18): its default company is Swedish and keeps books in SEK by
// the Sweden pack, with a dozen posted entries over the last three months, one of them reversed, one
// draft, two cost centres and a project. Everything goes through the product's own functions, as
// acme's administrator: `applyPack`, the record store, `postManualEntry` and `reverseEntry`.
// Repeat-safe: cost centres and the project are found by their code, entries by their `reference`,
// lines by their position, and a command has the same id on every run.
import { createHash } from 'node:crypto';

export const LEDGER_FEATURES = ['money.entities', 'money.packs', 'ledger.core'];
/** The types the generic seed leaves to this file. */
export const LEDGER_SEEDED_TYPES = ['ledger_cost_center', 'ledger_project'];
export const COST_CENTERS = [
  { code: 'SALES', name: 'Sales' },
  { code: 'OPS', name: 'Operations' },
];
export const PROJECT = { code: 'WEB', name: 'Website renewal' };

const DAY_MS = 86_400_000;
/** The day `days` before `today` (UTC), `YYYY-MM-DD`. */
export const dayBefore = (today, days) =>
  new Date(today.getTime() - days * DAY_MS).toISOString().slice(0, 10);

/** Amounts are whole SEK; a line is `[account number, debit, credit, marks]`. */
const dr = (account, sek, marks = {}) => ({ account, debit: sek * 100, ...marks });
const cr = (account, sek, marks = {}) => ({ account, credit: sek * 100, ...marks });
const SALES = { costCenter: 'SALES' };
const OPS = { costCenter: 'OPS' };
const WEB = { costCenter: 'SALES', project: PROJECT.code };

/** `[reference, days ago, description, lines, settings]`, the oldest first. */
const ENTRIES = [
  [
    'SEED-01',
    88,
    'Opening balances',
    [dr('1930', 250_000), dr('1220', 80_000), cr('2081', 100_000), cr('2098', 230_000)],
    { kind: 'opening' },
  ],
  [
    'SEED-02',
    80,
    'Invoice for goods sold, 25 % VAT',
    [dr('1510', 62_500), cr('3001', 50_000, SALES), cr('2611', 12_500)],
  ],
  [
    'SEED-03',
    72,
    'Goods bought from a supplier, 25 % VAT',
    [dr('4010', 18_000, OPS), dr('2641', 4_500), cr('2440', 22_500)],
  ],
  ['SEED-04', 63, 'Payment from a customer', [dr('1930', 62_500), cr('1510', 62_500)]],
  [
    'SEED-05',
    55,
    'Office rent, 25 % VAT',
    [dr('5010', 12_000, OPS), dr('2641', 3_000), cr('1930', 15_000)],
  ],
  [
    'SEED-06',
    47,
    'Salaries with tax withheld',
    [dr('7210', 42_000, OPS), cr('2710', 12_600), cr('1930', 29_400)],
  ],
  ['SEED-07', 39, 'Bank charges', [dr('6570', 250, OPS), cr('1930', 250)]],
  [
    'SEED-08',
    31,
    'Consulting services sold, 25 % VAT',
    [dr('1510', 37_500), cr('3041', 30_000, WEB), cr('2611', 7_500)],
  ],
  ['SEED-09', 24, 'Payment to a supplier', [dr('2440', 22_500), cr('1930', 22_500)]],
  [
    'SEED-10',
    17,
    'Advertising booked twice',
    [dr('5910', 8_000, SALES), dr('2641', 2_000), cr('2440', 10_000)],
    { reverse: true },
  ],
  [
    'SEED-11',
    10,
    'Website work by a subcontractor, 25 % VAT',
    [dr('4600', 14_000, WEB), dr('2641', 3_500), cr('2440', 17_500)],
  ],
  [
    'SEED-12',
    4,
    'Sale paid to the bank, 25 % VAT',
    [dr('1930', 5_000), cr('3001', 4_000, SALES), cr('2611', 1_000)],
  ],
  [
    'SEED-13',
    1,
    'Travel expenses, not yet checked',
    [dr('5800', 1_200, OPS), cr('1930', 1_200)],
    { post: false },
  ],
];

/** The entries of a seed run on `today`, the oldest first. Amounts are minor units of SEK. */
export function ledgerPlan(today = new Date()) {
  return ENTRIES.map(([reference, ago, description, lines, settings = {}]) => ({
    reference,
    date: dayBefore(today, ago),
    description,
    lines,
    kind: settings.kind ?? 'manual',
    post: settings.post ?? true,
    reverse: settings.reverse ?? false,
  }));
}

/** The command id of `name` in a tenant: the same on every run. */
export function seedId(tenantId, name) {
  const h = createHash('sha256').update(`seed:ledger:${tenantId}:${name}`).digest('hex');
  const variant = ((Number.parseInt(h[16], 16) & 3) | 8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Whether a posting or a reversal was refused because its day is in a locked period. */
const isLocked = (error) => error?.issues?.some((issue) => issue.code === 'period_locked') === true;

async function switchFeatures(tenantId, env) {
  const { connectSeed } = await import('./connect.mjs');
  const { loadDbEnv } = await import('../../packages/db/src/env.ts');
  const sql = connectSeed(loadDbEnv('admin', env).platformUrl);
  try {
    const features = JSON.stringify(Object.fromEntries(LEDGER_FEATURES.map((k) => [k, true])));
    await sql.unsafe(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::text::jsonb`,
      [tenantId, features],
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Makes the default company Swedish and in SEK where that is still open. Answers the company, or the
 * reason this seed leaves its books alone: another country, or a currency that is fixed already.
 */
async function swedishCompany(ctx, name) {
  const { ensureDefaultEntity } = await import('../../packages/records/src/entities.ts');
  const { updateEntity } = await import('../../packages/server/src/money/entities.ts');
  const entity = await ensureDefaultEntity(ctx.db, ctx.actor, { name });
  const ready = (e) => e.country === 'SE' && e.baseCurrency === 'SEK';
  if (ready(entity)) return { entity };
  if (entity.country && entity.country !== 'SE') {
    return { reason: `the default company is in ${entity.country}` };
  }
  if (entity.currencyLockedAt && entity.baseCurrency !== 'SEK') {
    return { reason: `the default company books in ${entity.baseCurrency} already` };
  }
  return {
    entity: await updateEntity(ctx, {
      id: entity.id,
      expectedVersion: entity.version,
      patch: { country: 'SE', baseCurrency: 'SEK' },
    }),
  };
}

async function listAll(store, query) {
  const rows = [];
  let cursor = null;
  do {
    const page = await store.list({ ...query, limit: 200, ...(cursor ? { cursor } : {}) });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor);
  return rows;
}

/** The ids of the rows of a dimension by code, those missing made. */
async function dimension(store, ledgerType, wanted) {
  const { type, f } = ledgerType;
  const have = new Map(
    (await listAll(store, { typeId: type.id })).map((row) => [row.values[f.code], row.id]),
  );
  for (const { code, name } of wanted) {
    if (have.has(code)) continue;
    const values = { [f.code]: code, [f.name]: name, ...(f.active ? { [f.active]: true } : {}) };
    have.set(code, (await store.create(type.id, { values })).id);
  }
  return have;
}

const is = (field, value) => ({
  v: 1,
  root: { op: 'eq', left: { field }, right: { value } },
});

/**
 * Seeds the books of `tenantId` as its user `adminId`. Answers what it did: `made` entries created,
 * `posted`, `reversed`, `leftOut` (the references a locked period refused), or `reason` when the
 * company cannot take Swedish books, and then nothing of the ledger was written.
 */
export async function seedLedger({
  tenantId,
  adminId,
  name = 'Acme',
  today = new Date(),
  env = process.env,
}) {
  const db = await import('../../packages/db/src/index.ts');
  const cfg = await import('../../packages/config/src/server/index.ts');
  const { createRecordStore } = await import('../../packages/records/src/index.ts');
  const { applyPack } = await import('../../packages/server/src/packs/index.ts');
  const { requireLedgerTypes } = await import('../../packages/server/src/ledger/context.ts');
  const { postManualEntry } = await import('../../packages/server/src/ledger/post.ts');
  const { reverseEntry } = await import('../../packages/server/src/ledger/reverse.ts');

  await switchFeatures(tenantId, env);
  const runtime = await db.platformApi().tenant_runtime(tenantId);
  cfg.resetLoaderCaches();
  const { schema, policy } = await cfg.loadAccess({
    tenantId,
    user: { id: adminId },
    features: runtime?.features ?? [],
  });
  const tdb = db.getTenantDb(tenantId);
  const actor = { userId: adminId, staffId: null, requestId: 'seed' };
  const store = createRecordStore({ db: tdb, schema, policy, actor });
  const ctx = {
    ...{ db: tdb, actor, schema, policy, store },
    tenant: { id: tenantId, name },
    limits: runtime?.limits ?? {},
  };

  const done = { made: 0, posted: 0, reversed: 0, leftOut: [] };
  const company = await swedishCompany(ctx, name);
  if (!company.entity) return { ...done, reason: company.reason };
  const { packId } = await applyPack(ctx, { legalEntityId: company.entity.id });

  const types = requireLedgerTypes(schema);
  const { account, entry, line } = types;
  const accounts = new Map(
    (await listAll(store, { typeId: account.type.id, filter: is(account.f.pack, packId) })).map(
      (row) => [row.values[account.f.number], row.id],
    ),
  );
  const costCenters = await dimension(store, types.costCenter, COST_CENTERS);
  const projects = await dimension(store, types.project, [PROJECT]);

  const money = (amount) => ({ amount, currency: 'SEK' });
  const lineValues = (entryId, planned, position) => {
    const id = accounts.get(planned.account);
    // An account a developer removed: the entry cannot be made whole, which is worth a failure.
    if (!id) throw new Error(`seed: the pack has no account ${planned.account}`);
    return {
      [line.f.entry]: entryId,
      [line.f.position]: position,
      [line.f.account]: id,
      ...(planned.debit ? { [line.f.debit]: money(planned.debit) } : {}),
      ...(planned.credit ? { [line.f.credit]: money(planned.credit) } : {}),
      ...(planned.costCenter ? { [line.f.cost_center]: costCenters.get(planned.costCenter) } : {}),
      ...(planned.project ? { [line.f.project]: projects.get(planned.project) } : {}),
    };
  };

  for (const planned of ledgerPlan(today)) {
    const { reference } = planned;
    let [row] = (
      await store.list({
        typeId: entry.type.id,
        filter: is(entry.f.reference, reference),
        limit: 1,
      })
    ).rows;
    if (!row) {
      row = await store.create(entry.type.id, {
        values: {
          [entry.f.kind]: planned.kind,
          [entry.f.legal_entity]: company.entity.id,
          [entry.f.entry_date]: planned.date,
          [entry.f.description]: planned.description,
          [entry.f.reference]: reference,
        },
      });
      done.made += 1;
    }
    if (row.values[entry.f.status] === 'draft') {
      // A run that stopped half way left a draft with some of its lines.
      const there = new Set(
        (await listAll(store, { typeId: line.type.id, filter: is(line.f.entry, row.id) })).map(
          (l) => l.values[line.f.position],
        ),
      );
      for (const [i, planLine] of planned.lines.entries()) {
        if (there.has(i + 1)) continue;
        await store.create(line.type.id, { values: lineValues(row.id, planLine, i + 1) });
      }
    }
    if (!planned.post) continue;
    try {
      row = await store.get(entry.type.id, row.id);
      if (row.values[entry.f.status] === 'draft') {
        row = await postManualEntry(ctx, {
          id: row.id,
          expectedVersion: row.version,
          commandId: seedId(tenantId, `${reference}:post`),
        });
        done.posted += 1;
      }
      if (planned.reverse && row.values[entry.f.status] === 'posted') {
        await reverseEntry(ctx, {
          id: row.id,
          commandId: seedId(tenantId, `${reference}:reverse`),
        });
        done.reversed += 1;
      }
    } catch (error) {
      if (!isLocked(error)) throw error;
      done.leftOut.push(reference);
    }
  }
  return done;
}
