// KAS8: what one `send` costs the database when there are many tenants (docs/design/part-46.md Q46.37):
// 5,000 of them with 1,000,000 turns of the last day. The tables are filled once (`kas8-fill.mjs`);
// each run that writes has a copy of that database.
//
// - ALL STATEMENTS OF ONE SEND TOGETHER, as the process waits for them (`wire.ts`): sign-in, features,
//   settings of the transactions, `begin` and `commit` included; for a user with an ordinary number of turns.
// - THE PLANS of the same sends, from `auto_explain`: a sequential scan of a table that has more than
//   `SMALL` rows is a miss, whatever the time. On a smaller table it is the right plan and is only named:
//   every table that grows with the tenants has a row for each of them here. The first send, which fills
//   the caches of its process, is explained too.
// - One user with 50,000 turns, whose own turns two statements read: said apart.
// - THE CLEAN-UP of a tenant with 5,000 turns past their day, all runs of the job together, with one
//   among them that cannot be ended: it stays and the others go.
// - The audit rows of a turn with four reads.
import { AUDIT_ALL } from '../lib.mjs';
import { copyDatabase, DATABASE, explainDatabase, rowsOf } from './database.mjs';
import { inChild, sendsIn } from './kas6.mjs';
import { FULL, fill } from './kas8-fill.mjs';
import { inOwnRun, makeTurnsBase, p95, quantile, up } from './turns.mjs';

export const SENDS = 200;
/** Sends of the user with many turns, sends that are explained, and sends with four reads. */
export const OF_ONE = 60;
const EXPLAINED = 5;
const FOUR_READS = 10;
export const MAX_MS = 50;
export const MAX_CLEAN_MS = 1000;
export const MAX_AUDIT = 6;
export const TARGET =
  `${FULL.tenants} tenants, ${FULL.turns} turns: statements of one send at most ${MAX_MS} ms at p95, ` +
  `index scans only, clean-up at most ${MAX_CLEAN_MS} ms a tenant, at most ${MAX_AUDIT} audit rows`;
/** A table with no more rows is read whole by a planner that is right. */
const SMALL = 1000;

const COPIES = { send: `${DATABASE}_send`, clean: `${DATABASE}_clean` };

/** The two statements that read all turns of the user, by a piece of their text. */
const OF_ALL_TURNS = {
  'count of leases': (text) =>
    /select count\(\*\)::int as n\s+from tenant\.assistant_turns/.test(text),
  leftTurns: (text) =>
    /from tenant\.assistant_turns t[\s\S]+order by t\.created_at, t\.id/.test(text),
};
const nameOf = (text) => Object.entries(OF_ALL_TURNS).find(([, is]) => is(text))?.[0];

const sum = (numbers) => numbers.reduce((all, n) => all + n, 0);
export const timeOf = ({ statements }) => sum(statements.map(({ ms }) => ms));

/** Every node of a plan of `auto_explain`. */
function* nodesOf(node) {
  yield node;
  for (const child of node.Plans ?? []) yield* nodesOf(child);
}

/** One line for a plan: how each table is read, and how many rows came or were thrown away. */
export function planLine(plan) {
  const scans = [...nodesOf(plan.Plan)].flatMap((node) => {
    const way = node['Node Type'];
    const on = node['Relation Name'] ?? (way.startsWith('Bitmap Index') ? '' : null);
    if (on === null) return [];
    const away = node['Rows Removed by Filter'];
    return [
      [
        way,
        node['Index Name'] && `using ${node['Index Name']}`,
        on && `on ${on}`,
        `(${node['Actual Rows']} rows${away ? `, ${away} filtered out` : ''}` +
          `${node['Actual Loops'] > 1 ? `, ${node['Actual Loops']} times` : ''})`,
      ]
        .filter(Boolean)
        .join(' '),
    ];
  });
  return scans.join('; ') || plan.Plan['Node Type'];
}

/**
 * The tables that are read whole, each with its schema (two have a table `tenants`); `rows` says how many
 * rows each has: `big` ones and the others. PostgreSQL gives -1 for a table it has never counted.
 */
export function wholeReads(plans, rows) {
  const names = new Set(
    plans.flatMap((plan) =>
      [...nodesOf(plan.Plan)]
        .filter((node) => node['Node Type'] === 'Seq Scan')
        .map((node) => `${node.Schema}.${node['Relation Name']}`),
    ),
  );
  const isBig = (name) => !(rows.get(name) >= 0 && rows.get(name) <= SMALL);
  return { big: [...names].filter(isBig), small: [...names].filter((name) => !isBig(name)) };
}

export function readingOf(run, size = FULL, { sends: least = SENDS, ofOne = OF_ONE } = {}) {
  const { filled, sends, one, plans, tableRows, clean, audit, seconds = 0 } = run;
  const none = (why) => ({ value: null, pass: false, detail: `no reading: ${why}` });
  for (const key of ['tenants', 'turns', 'ofOne', 'due']) {
    if (filled[key] < size[key]) return none(`${key}: ${filled[key]}, fewer than ${size[key]}`);
  }
  // Statistics of a table that has changed since, or that were never taken, give other plans.
  if (filled.changedSince > 0 || Math.abs(filled.believed - filled.turns) > filled.turns / 20) {
    return none('the statistics are not fresh');
  }
  if (sends.length < least || one.length < ofOne) return none('too few sends');
  if (plans.length === 0) return none('no plan was heard');
  if (audit.length === 0) return none('no audit row was found');
  if (clean.kept !== clean.runs.length || !clean.poisonedStays || clean.left !== 1) {
    return none(`the clean-up left ${clean.left} turns; the poisoned one was to be the only one`);
  }
  const { big, small } = wholeReads(plans, tableRows);
  const value = {
    p95Ms: up(p95(sends.map(timeOf))),
    wholeReads: big.length,
    cleanUpMs: up(sum(clean.runs.map(({ ms }) => ms))),
    auditRows: Math.max(...audit),
  };
  const pass =
    value.p95Ms <= MAX_MS &&
    value.wholeReads === 0 &&
    value.cleanUpMs <= MAX_CLEAN_MS &&
    value.auditRows <= MAX_AUDIT;
  const count = quantile(
    sends.map(({ statements }) => statements.length),
    0.5,
  );
  const apart = Object.keys(OF_ALL_TURNS).map((name) => {
    const times = one.flatMap(({ statements }) =>
      statements.filter(({ text }) => nameOf(text) === name).map(({ ms }) => ms),
    );
    return `${name} p95 ${times.length > 0 ? up(p95(times)) : '?'} ms`;
  });
  return {
    value,
    pass,
    detail:
      `statements of one send p95 ${value.p95Ms} ms, median ` +
      `${up(quantile(sends.map(timeOf), 0.5))} ms (${count} statements, ${sends.length} sends); ` +
      `${big.length > 0 ? `read whole: ${big.join(', ')}` : 'no large table read whole'}` +
      `${small.length > 0 ? ` (small ones: ${small.join(', ')})` : ''}; ` +
      `a user with ${filled.ofOne} turns p95 ${up(p95(one.map(timeOf)))} ms (${apart.join(', ')}); ` +
      `clean-up of ${filled.due} turns ${value.cleanUpMs} ms in ${clean.runs.length} runs, the ` +
      `poisoned one stays; ${value.auditRows} audit rows; ${filled.tenants} tenants, ` +
      `${filled.turns} turns in ${seconds} s`,
  };
}

/** The most audit rows that one request wrote for these turns. */
const auditRowsOf = (name, tenantId, sends) =>
  rowsOf(
    name,
    `select count(*)::int as n from ${AUDIT_ALL} a
      where a.tenant_id = '${tenantId}' and a.request_id in (
        select b.request_id from ${AUDIT_ALL} b
         where b.tenant_id = '${tenantId}' and b.action = 'assistant.turn_start'
           and b.object_id in (${sends.map(({ turnId }) => `'${turnId}'`).join(', ')}))
      group by a.request_id`,
  ).map(({ n }) => n);

/** How many rows the planner believes each table has, by its schema and name. */
export const tableRowsOf = (name) =>
  new Map(
    rowsOf(
      name,
      `select n.nspname || '.' || c.relname as name, c.reltuples
         from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'p')`,
    ).map(({ name: table, reltuples }) => [table, reltuples]),
  );

/** All of KAS8 on `base`, whose tables are filled already; answers what `readingOf` takes. */
export async function runOn(
  base,
  filled,
  {
    sends: n = SENDS,
    ofOne = OF_ONE,
    fourReads = FOUR_READS,
    explain = EXPLAINED,
    log = () => {},
  } = {},
) {
  const { name, world } = base;
  const copies = { send: `${name}_send`, clean: `${name}_clean` };
  copyDatabase(name, copies.send, { large: true });
  copyDatabase(name, copies.clean, { large: true });
  log('two copies are made');
  const { sends, one, four } = await inChild(copies.send, base, async (child) => {
    const sends = await sendsIn(child, { n });
    log(`${n} sends, p95 ${up(p95(sends.map(timeOf)))} ms`);
    const one = await sendsIn(child, { who: 'off', n: ofOne });
    return { sends, one, four: await sendsIn(child, { n: fourReads, reads: 4, warm: 0 }) };
  });
  const audit = auditRowsOf(copies.send, world.tenantId, four);
  log('the user with many turns and the turns with four reads are done');

  // Last on this copy: a plan costs time, so no send that is explained is timed.
  explainDatabase(copies.send);
  const { explained, ofMany } = await inChild(copies.send, base, async (child) => ({
    explained: await sendsIn(child, { n: explain, warm: 0 }),
    ofMany: await sendsIn(child, { who: 'off', n: 1, warm: 0 }),
  }));
  const tableRows = tableRowsOf(copies.send);

  const { dueTenant, poisoned } = filled;
  const clean = await inChild(copies.clean, base, (child) =>
    child.ask({ do: 'clean', tenantId: dueTenant, poisoned }),
  );
  const left = rowsOf(
    copies.clean,
    `select id from tenant.assistant_turns where tenant_id = '${dueTenant}' and expires_at <= now()`,
  );
  const plansOf = (list) => list.flatMap(({ plans }) => plans);
  return {
    filled,
    sends,
    one,
    audit,
    plans: [...plansOf(explained), ...plansOf(ofMany)],
    onePlans: plansOf(ofMany).filter((plan) => nameOf(plan['Query Text'])),
    // The plans of one send with full caches, for the report.
    sendPlans: explained.at(-1).plans,
    tableRows,
    clean: { ...clean, left: left.length, poisonedStays: left.some(({ id }) => id === poisoned) },
  };
}

/** Where the time of a send goes: each statement by its first words, the dearest first. */
export function costs(sends) {
  const by = new Map();
  for (const { text, ms } of sends.flatMap(({ statements }) => statements)) {
    const key = text.replace(/\s+/g, ' ').trim().slice(0, 90);
    const [n, all] = by.get(key) ?? [0, 0];
    by.set(key, [n + 1, all + ms]);
  }
  return [...by]
    .map(([text, [n, all]]) => ({
      text,
      'a send': +(n / sends.length).toFixed(1),
      ms: +(all / sends.length).toFixed(2),
    }))
    .sort((a, b) => b.ms - a.ms);
}

/** `pnpm kpi:assistant --only KAS8`; `turns` fills so many, for development. */
export const measureKas8 = ({ turns } = {}) =>
  inOwnRun('KAS8', [...Object.values(COPIES), DATABASE], async ({ folder, log, seconds }) => {
    const size = turns
      ? { tenants: 500, turns, ofOne: Math.ceil(turns / 20), ofUser: 200, due: 1000 }
      : FULL;
    const base = await makeTurnsBase(DATABASE, folder);
    log(`the workspace is ready; filling ${size.turns} turns of ${size.tenants} tenants`);
    const filled = await fill(DATABASE, base.world, size);
    log('filled and analyzed');
    const run = await runOn(base, filled, { log });
    console.table(costs(run.sends).slice(0, 12));
    for (const plan of run.sendPlans) {
      console.log(`plan: ${plan['Query Text'].replace(/\s+/g, ' ').trim().slice(0, 110)}`);
      console.log(`      ${planLine(plan)}`);
    }
    for (const plan of run.onePlans) {
      console.log(`plan (${filled.ofOne} turns), ${nameOf(plan['Query Text'])}: ${planLine(plan)}`);
    }
    const cleaned = run.clean.runs.map(({ ms }) => Math.round(ms));
    console.log(`clean-up, ms of each run: ${cleaned.join(', ')}`);
    console.table(costs(run.clean.runs).slice(0, 6));
    return readingOf({ ...run, seconds: seconds() }, size);
  });
