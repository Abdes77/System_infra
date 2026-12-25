# Hand-over: chain F repairs 6 (branch `claude/chain-f-repairs-6`)

Written 25 December 2026, about 02:50 UTC, by the builder of this branch, before the account's
limit. Nothing is pushed. The worktree is `/home/user/repair6`.

## What is on the branch

| Commit | Repair | State |
| --- | --- | --- |
| `2e11cd674` | F5: no upload is called clean without a named scanner | built, red test first, decision recorded |
| `4f3ef848a` | merge of `origin/claude/chain-f-repairs-2` (`9ba12ae6d`), as asked, before R2-2 | no conflict |
| `8358372b8` | R2-2: the script runtime puts neither `fetch` nor the console back | built, red test first in both entries, decision recorded |

Checks run on the branch as it stands: `pnpm typecheck` exit 0, `pnpm lint` exit 0, `pnpm check`
exit 0, `node tools/checks/frozen.mjs --reviewed` ok (54 files). Tests run: `packages/server/test/files/scan.test.ts`
(10 passed), the six production cases of `packages/server/test/health/ready-route.test.ts`
(`-t production`), and all eight files of `packages/script-sdk/test` and
`packages/script-sandbox/test` (268 passed).

**Not run, and owed before the pull request:** the shared database lock was held by a full
`pnpm verify` of another worktree for the whole time, so the files above ran through a scratch
vitest configuration without the global database setup (they open no database), and these did not
run at all: the rest of `ready-route.test.ts` (20 cases that need the database),
`packages/server/test/files/scan-job.test.ts`, and the suites whose helper now names the stand-in
(`test/print/*`, `test/reports/*`, `test/procedures/print.test.ts`,
`test/procedures/access-t12d-flow.test.ts`, `test/kept-files/*`, `test/isolation/part-03.test.ts`,
`test/isolation/kept-files.test.ts`, `test/inbox/media.test.ts`). They take `FILES_SCAN=eicar`
from `.env.test` or from their helper; the full verify on GitHub covers them, and the browser suite
gets the value from `.env.e2e`.

R2-2 is not the last commit in time only if F3 and F4 are built on this branch afterwards; the
coordinator asked for it last, and it was built early because of the limit.

## Repairs of the independent review R6 (25 December 2026, from 03:10 UTC)

M1 (allowlist of globals), M2 (`core.mjs` in `workerd`, with a test that runs it there), S1 (attached
files are kept without a verdict), S2 (the stand-in scanner only in a local run), S3 (every console
method), L1 and L2 (a state per run), L4 (RUNBOOK): one commit each, red test first; the decisions are
the last entry of chain F in `docs/DECISIONS.md`. What a script breaks for its own later runs is
noted in `autobuild/specs/T19C/SPEC.md`. `pnpm install` is needed once (`workerd`).

## Open: F4 (medium), not started in code

**Finding.** An import started in a support session writes its rows in the job as the member alone:
`import.start` has `actor_staff_id`, the rows of the inline import have it, the rows of
`records.import` have none (`packages/server/src/jobs/records-import.ts:364` builds the access with
`recipientAccess`, which sets `staffId: null`; line 426 `importedBy`).

**Design (decided, not built).** A job has no starting actor (`JobContext`, `packages/jobs/src/registry.ts`),
and the sweep (`jobs/records-import-sweep.ts`) queues the job again from the table alone, so the
staff id has to live on the import row:

1. An additive tenant migration after `4630_assistant_files.sql`:
   `alter table tenant.imports add column if not exists started_by_staff uuid;` (null: no support session).
2. `writeImport` (`packages/server/src/imports/start.ts`) takes `staffId` and writes it;
   `importStart` (`procedures/csv.ts:430`) passes `ctx.actor.staffId ?? null`. Scheduled imports
   pass null: `import-schedules/store.ts:143` refuses a support session already.
3. `recipientAccess(db, tenantId, userId, requestId, staffId = null)`
   (`notifications/recipient.ts:46`) puts it into the actor; the import job reads the column in
   `readImport` and passes it, and `importedBy` carries it, so every `record.create` and
   `record.update` of the job has `actor_staff_id`.
4. The migration means another schema: the runs need a database of their own (the global test
   setup migrates the shared `multi` and `moved` databases too), as `/home/user/repair4` does with
   its `iso` wrapper (private namespaces around a Postgres of its own).

**The other jobs queued from a support session that write records as the person** (survey done):

- Workflow runs with `runAs: trigger`: the run's person is the writer of the record version
  (`workflows/triggers.ts:230`, `versionActorOf`, which reads `actor_user_id` of
  `tenant.record_versions` and drops `actor_staff_id`, a column that table has); the principal is
  built with `staffId: null` (`workflows/principal.ts:57`, `workflows/runs.ts:272, 433`,
  `jobs/workflows-step.ts:115`). So a record changed in a support session starts a run that writes
  as the member without the staff id. Same repair shape: `versionActorOf` answers the staff id too,
  the run row keeps it (a nullable column on `tenant.workflow_runs`), `principalOf` passes it on.
  This one is not proven by a run yet; prove it first.
- `procedures/workflows.ts:678` (`startedBy: t.user.id`, a manual start): check whether a support
  session may start a run at all (`workflows/caller-holder.ts:19` has a staff check).
- Print and report jobs (`print/render.ts:82`, `reports/export.ts:132`, `print/email.ts:86`) write
  files and mail, not records, as the person with `staffId: null`: suspicion S3 of the review; the
  same column on their output rows would close it.
- Not affected: `records.links.apply`, `records.unique.build`, `records.number.fill`,
  `formula.*`, `totals.*` (system actor, no person), notifications and comments (read as the
  person, write nothing of the person's), scheduled imports (refused in a support session).

**Red test** (proved the finding on main; put it under `packages/server/test/` and assert that the
job's `record.create` rows have the staff id):

```ts
// Throw-away test of review F (deleted after the run): what the audit says of records that an
// import started in a support session writes.
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { appendFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';
const out = (...a: unknown[]) => appendFileSync('/tmp/claude-0/s/418002599696/scratchpad/review-f/support-jobs.out', a.join(' ') + '\n');
import { registerServerJobs } from '../../src/jobs/index.ts';
import { registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { rpc, tenantRows } from '../offline/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

let ws: Workspace;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  ws = await crmWorkspace('standard');
  await grantTenantFeature(ws.tenantId, 'records.csv');
  app = testApp({ usage: async () => {} });
  resetJobs();
  registerRecordsImportJob({});
  registerServerJobs();
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

it('review F: audit rows of an import started in a support session', async () => {
  const member = ws.members.sales;
  const support = await supportSession(app, member.userId, ws);
  const me = await rpc<{ support?: { staffId: string } | null }>(app, support, ws.host, 'me.get');
  const staffId = me.data.support?.staffId;
  out('REVIEW-F me.support', JSON.stringify(me.data.support));

  // 1. The inline import, written inside the request.
  const inline = await rpc(app, support, ws.host, 'records.importCsv', {
    typeId: DEAL,
    mode: 'create',
    dryRun: false,
    csv: 'name,stage\r\nF inline row,lead\r\n',
  });
  out('REVIEW-F importCsv', inline.status, JSON.stringify(inline.data).slice(0, 200));

  // 2. The import as a job.
  const started = await rpc<{ importId: string }>(app, support, ws.host, 'records.importStart', {
    typeId: DEAL,
    mode: 'create',
    csv: 'name,stage\r\nF job row 0,lead\r\nF job row 1,lead\r\n',
  });
  out('REVIEW-F importStart', started.status, JSON.stringify(started.data).slice(0, 200));
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });

  const imports = await tenantRows(
    ws.tenantId,
    `select status, created, failed from tenant.imports where tenant_id = $1::uuid`,
    [ws.tenantId],
  );
  out('REVIEW-F imports', JSON.stringify(imports));
  const audit = await tenantRows<{
    action: string;
    actor_user_id: string | null;
    actor_staff_id: string | null;
    n: string;
  }>(
    ws.tenantId,
    `select action, actor_user_id::text, actor_staff_id::text, count(*)::text as n
       from tenant.audit_log where tenant_id = $1::uuid
        and at > now() - interval '5 minutes'
      group by 1, 2, 3 order by 1, 3`,
    [ws.tenantId],
  );
  for (const row of audit) {
    out(
      'REVIEW-F audit',
      row.action,
      'user=' + (row.actor_user_id === member.userId ? 'member' : row.actor_user_id),
      'staff=' + (row.actor_staff_id === null ? 'NULL' : row.actor_staff_id === staffId ? 'staff' : row.actor_staff_id),
      'rows=' + row.n,
    );
  }
  expect(started.status).toBe(200);
}, 120_000);
```

## Open: F3 (medium), not started in code

**Finding.** Role `sales` of the CRM template may `create` a `quote_line` without a condition
(`templates/crm/objects/roles.json`, the rule of type `0190f200-0000-7000-8000-000000000107`),
while a quote may only be updated by its owner: a seller adds a line of minus 999.00 to a
colleague's quote and its stored total goes from 1 000.00 to 1.00.

**Pairs found.** `templates/crm` is the only template. The only stored total over children in it is
`quote.total = SUM(quote_line.amount)` (`objects/quote.json:191`); no other formula of any template
reads a child type. So the one pair is `quote_line` and `quote` (field `quote` of the line).

**Design (decided, not built): one optional member in the rule language, no CRM code.** The link
rule of design part 12, 2.9 and 2.10 (`via: [{ field }]` on a role's action rule) already allows a
record through the record it points to, compiled inside the record store
(`packages/records/src/store/condition.ts`, `branchesOf` and the branch compiler at lines 86 to 200),
but always through the target's **read** condition. Extend the entry with an optional
`action: 'read' | 'update'` (default `read`): the branch then asks the target type's update
condition of the same policy (one step, as today). It is JSON, never code. Places:

- `packages/config/src/format/schema.ts:259` (`accessRule`, `via` entries are a strict object:
  add the optional `action`), `format/stack.ts` (`conditionRules`), `packages/permissions/src/policy.ts`
  (`buildAccessPolicy` carries the member into the branch; `delegation.ts` compares `via` as canonical
  JSON already), `packages/records/src/store/condition.ts` (the branch's target condition by action).
- Every place of `packages/permissions/src/policy.ts` that handles a branch must carry the new
  member, or the rule is silently widened or dropped: `viaFields` (line 82, accepts exactly
  `{ field }` today), the role's entries (lines 133 to 140), the union with its duplicate key
  `[field, when]` (line 193: the action belongs in the key), the copy (line 371), the intersection
  (lines 435 to 450, which leaves branches out and reads such a rule as false), and the checked
  parse of a handed-over policy (lines 536 to 545, which rebuilds each branch from `field` and
  `when` alone and would drop the action, turning "may update the parent" into "may read the
  parent"). In the store, `branchesOf` (`condition.ts:86`) must refuse an unknown `action` (never
  allows), and for `update` the target must be readable too: the branch asks the target's read
  condition and its update condition together, as the store does for an update.
- Also look at every reader of a policy outside the store that judges a rule by itself: the
  device copy of part 13, `rule-compare.ts`, the blocks that hide a button, the matrix
  (`packages/permissions/test/matrix`).
- Contracts that name `via`: `docs/contracts/records.md` section 3.4, `configuration.md` section 2.8,
  `permissions.md` sections 1.3, 1.5, 3.2, 4.2, 4.3, and their frozen tests: record the clause and
  the reason in `docs/DECISIONS.md` and have it independently reviewed (a permissions change).
- The template: for role `sales`, type `quote_line`:
  `create: { allow: true, via: [{ field: <quote>, action: 'update' }] }`, and `update` and
  `delete` keep their owner condition and get the same `via` (a branch is the role's `when` and the
  link together, design 2.10). Role `admin` is unconditional and stays so.
- Why this covers every way in: create checks the write condition on the stored row after the
  insert (`store/write.ts:400`), update checks it on the stored row before the change
  (`locked.authorize`, line 442) and on the new row after it (line 603), so a line cannot be moved
  to a parent the person may not update; bulk, import, workflows, the member API, the AI tools and
  scripts all write through the record store. Still to confirm by a test each: the import job's dry
  run (`dryRowOf` in `jobs/records-import.ts`) judges rows in memory and must not call a row
  allowed that the store refuses, and the block that offers "add line" should hide the button.
- Existing tenants: the role is a template object, so they get the narrower rule by the template
  upgrade (`packages/server-admin/src/config/upgrade.ts`, test `packages/server-admin/test/crm-upgrade.test.ts`);
  a tenant that changed its `sales` role keeps its own and must be listed for staff.

**Red test** (proved the finding on main; the last create must answer 403 and the total stay):

```ts
// Throw-away test of review F (deleted after the run): a seller adds a line to a colleague's quote.
import { appendFileSync } from 'node:fs';
import { resetLoaderCaches } from '@erp/config/server';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { resetJobs, runJobsUntilIdle, closeJobsHarness } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, COMPANY, crmWorkspace, type Member, objectOf, ROLE_IDS, type Workspace } from '../procedures/support.ts';

const out = (...a: unknown[]) =>
  appendFileSync('/tmp/claude-0/s/418002599696/scratchpad/review-f/quote-lines.out', `${a.join(' ')}\n`);
const QUOTE = objectOf('record_type', 'quote').id;
const QUOTE_LINE = objectOf('record_type', 'quote_line').id;
const F = {
  companyName: objectOf('field', 'name', COMPANY).id,
  company: objectOf('field', 'company', QUOTE).id,
  status: objectOf('field', 'status', QUOTE).id,
  total: objectOf('field', 'total', QUOTE).id,
  notes: objectOf('field', 'notes', QUOTE).id,
  quote: objectOf('field', 'quote', QUOTE_LINE).id,
  position: objectOf('field', 'position', QUOTE_LINE).id,
  product: objectOf('field', 'product', QUOTE_LINE).id,
  quantity: objectOf('field', 'quantity', QUOTE_LINE).id,
  unitPrice: objectOf('field', 'unit_price', QUOTE_LINE).id,
};
interface Row { id: string; version: number; values: Record<string, unknown> }
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
const call = <T>(m: Member, procedure: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(procedure, input));

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  await setUserRoles(ws.db, { userId: null, staffId: null, requestId: 'review-f' }, ws.mover.userId, [ROLE_IDS.sales]);
  resetLoaderCaches();
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 30_000);

it('review F: seller B and a quote of seller A', async () => {
  const a = ws.members.sales;
  const b = ws.mover;
  const company = await call<Row>(a, 'records.create', { typeId: COMPANY, values: { [F.companyName]: 'Review F Ltd' } });
  const quote = await call<Row>(a, 'records.create', { typeId: QUOTE, values: { [F.company]: company.data.id, [F.status]: 'draft' } });
  const own = await call<Row>(a, 'records.create', {
    typeId: QUOTE_LINE,
    values: { [F.quote]: quote.data.id, [F.position]: 1, [F.product]: 'A line', [F.quantity]: 1, [F.unitPrice]: { amount: 100000, currency: 'EUR' } },
  });
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const before = await call<Row>(a, 'records.get', { typeId: QUOTE, id: quote.data.id });
  out('A creates quote', quote.status, 'line', own.status, 'total before', JSON.stringify(before.data.values?.[F.total]));

  // B may not change A's quote, nor A's line.
  const upd = await call<Row>(b, 'records.update', { typeId: QUOTE, id: quote.data.id, expectedVersion: before.data.version, values: { [F.notes]: 'changed by B' } });
  out('B updates A quote ->', upd.status);
  const updLine = await call<Row>(b, 'records.update', { typeId: QUOTE_LINE, id: own.data.id, expectedVersion: own.data.version, values: { [F.quantity]: 5 } });
  out('B updates A line ->', updLine.status);
  // B adds a line of their own to A's quote.
  const added = await call<Row>(b, 'records.create', {
    typeId: QUOTE_LINE,
    values: { [F.quote]: quote.data.id, [F.position]: 2, [F.product]: 'B line', [F.quantity]: 1, [F.unitPrice]: { amount: -99900, currency: 'EUR' } },
  });
  out('B creates a line on A quote ->', added.status, JSON.stringify(added.data).slice(0, 120));
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const after = await call<Row>(a, 'records.get', { typeId: QUOTE, id: quote.data.id });
  out('total after', JSON.stringify(after.data.values?.[F.total]));
  // A cannot remove B's line (the owner condition).
  const del = await call<unknown>(a, 'records.delete', { typeId: QUOTE_LINE, id: added.data.id, expectedVersion: added.data.version });
  out('A deletes B line ->', del.status);
  expect(quote.status).toBe(200);
}, 120_000);
```
