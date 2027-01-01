// The canary of the own fields (KUP2; autobuild/SPEC.md Q47.207, docs/design/part-47.md section 9,
// rows 3, 15 and 17): one member has an own field of each type, with values that are nowhere else.
// Every way out of the product (canary-ways.ts) is run by a colleague of the same role, an admin, a
// member of another workspace and, where there is one, an API key, and by the member, and what it
// answers and sends holds none of it. A way that was not run is no proof: each shows an ordinary
// value of the same record, and every procedure of the two contracts is in a way or is named with
// its reason in `LEFT_OUT`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AUDIT_LOG_SOURCE, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { erasePersonalOnRecord } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { runAction } from '../../src/assistant/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { withholdJobMessage } from '../../src/jobs/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { contextOf } from '../assistant/support.ts';
import { ensureStandardPlan } from '../billing/support.ts';
import { captureOutput, otherSchemas, tenantRows } from '../connectors/leak-support.ts';
import { rootsOf } from '../connectors/needles.ts';
import { callAs } from '../isolation/api.ts';
import { entryOf, portalContractProcedures, tenantProcedures } from '../isolation/registry.ts';
import { APP_HOST, refresh } from '../isolation/world.ts';
import { rowsOf } from '../notifications/support.ts';
import {
  auditFile,
  auditFilters,
  auditRows,
  type Caller,
  type CanaryWorld,
  callerOf,
  createCanaryWorld,
  EVERYBODY,
  faultsAcross,
  faultsOf,
  LEFT_OUT,
  marksIn,
  names,
  type Part,
  WAYS,
  type Who,
} from './canary-ways.ts';
import { dropQueue, openQueue, runSweep } from './sweep-support.ts';

// Files, PDFs and mail of this file stay in folders of their own.
for (const name of ['FILES_DIR', 'FAKE_PDF_DIR', 'FAKE_INBOX_DIR']) {
  process.env[name] = mkdtempSync(join(tmpdir(), `canary-${name.toLowerCase()}-`));
}
delete process.env.RESEND_API_KEY;
vi.setConfig({ testTimeout: 120_000 });

const DSN = 'https://canary@errors.example.test/1';
const DAY = 86_400_000;
/** Lines this file writes itself: found at the end, the capture of the console is live. */
const LINE = 'canary line of the log';

const consoleLines: string[] = [];
const streamWrites: string[] = [];
/** The error reports of the requests and of the jobs, as they would be sent. */
const reports: string[] = [];
const report = async (error: unknown, info: { requestId: string }): Promise<void> => {
  reports.push(envelopeOf(error, info.requestId, DSN), JSON.stringify(info));
};
const app = testApp({ reportError: report });

let w: CanaryWorld;
let stripe: Awaited<ReturnType<typeof startStripeMock>>;

beforeAll(async () => {
  captureOutput({ canary: LINE, consoleLines, streamWrites });
  resetJobs();
  registerServerJobs();
  configureJobs({ scrub: withholdJobMessage, report });
  await openQueue();
  // `signup.*` reads a Checkout session and a plan.
  stripe = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  process.env.STRIPE_MOCK_URL = stripe.url;
  await ensureStandardPlan();
  w = await createCanaryWorld(app);
}, 240_000);

afterAll(async () => {
  vi.restoreAllMocks();
  setEgressForTests(null);
  await Promise.all([w?.outside?.close(), stripe?.close(), dropQueue(), closeJobsHarness()]);
  // Without a world the setup has failed, and says why.
  if (!w) return;
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId];
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 60_000);

// ---------- the ways ----------

describe('every way out', () => {
  WAYS.forEach((way, i) => {
    it(`canary way ${i + 1}: ${way.name}`, async () => {
      const called = new Set<string>();
      const faults: string[] = [];
      for (const who of way.who ?? EVERYBODY) {
        const caller = callerOf(w, who);
        await refresh(caller.of);
        const parts = await way.run(w, caller);
        faults.push(
          ...(who === 'stranger with their ids'
            ? faultsAcross(w, parts)
            : faultsOf(w, { who, parts })),
        );
        // And every answer the way got, whether it hands it back or not.
        for (const { what, text } of caller.answers) {
          faults.push(...marksIn(w, text).map((mark) => `${who}: ${what}: holds ${mark}`));
        }
        // The admin has an own value on the same record (world.ts): nobody else is shown that one.
        const admins = { needles: who === 'admin' ? [] : [`${w.a.sentinel} own value`] };
        for (const { what, text } of [...parts, ...caller.answers]) {
          faults.push(...marksIn(admins, text).map((mark) => `${who}: ${what}: holds ${mark}`));
        }
        for (const path of caller.called) called.add(path);
      }
      expect(faults).toEqual([]);
      expect(way.paths.filter((path) => !called.has(path))).toEqual([]);
    });
  });
});

// ---------- complete ----------

const contractPaths = [...tenantProcedures, ...portalContractProcedures].map(({ path }) => path);

/** What the map and the ways say of these procedures that is not so. */
function gapsOf(paths: readonly string[], leftOut: Readonly<Record<string, string>>): string[] {
  const inWay = new Set(WAYS.flatMap((way) => way.paths));
  const entries = Object.keys(leftOut);
  return [
    ...paths
      .filter((path) => !inWay.has(path) && !entries.some((entry) => names(entry, path)))
      .map((path) => `${path} is in no way and has no reason`),
    ...paths
      .filter((path) => inWay.has(path) && entries.some((entry) => names(entry, path)))
      .map((path) => `${path} is in a way and is left out`),
    ...[...inWay].filter((path) => !paths.includes(path)).map((path) => `no procedure ${path}`),
    ...entries
      .filter((entry) => !paths.some((path) => names(entry, path)))
      .map((entry) => `${entry} names no procedure`),
    ...entries
      .filter((entry) => !/^answers no record data: \S/.test(leftOut[entry] as string))
      .map((entry) => `${entry} has no reason`),
  ];
}

const reads = tenantProcedures.filter(({ meta }) => meta.effect === 'read');
/** What a refusal to somebody who is not the owner of a row looks like. */
const NOT_THEIRS = [403, 404];

/** Every reading procedure as `who`, with its isolation input; what is wrong with the answers. */
async function runReads(who: 'colleague' | 'admin'): Promise<{ faults: string[]; ok: number }> {
  const faults: string[] = [];
  let ok = 0;
  const caller = callerOf(w, who);
  const appCookie = who === 'admin' ? w.a.ownerApp.cookie : w.sessions.colleagueApp.cookie;
  for (const { path, meta } of reads) {
    const entry = entryOf(path);
    if (!entry) throw new Error(`no isolation input for ${path}`);
    const call: Caller['call'] =
      meta.scope === 'app'
        ? (p, input) => callAs(app, { host: APP_HOST, cookie: appCookie }, p, input)
        : caller.call;
    await refresh(w.a);
    if (entry.prepare) {
      await entry.prepare(call, w.a.ids);
      await refresh(w.a);
    }
    const answer = await call(path, entry.input(w.a.ids));
    const text = JSON.stringify(answer.data ?? null);
    // The two where the world of this file answers what the isolation suite cannot reach.
    const valid = path === 'dataSources.rows' ? [200] : (entry.valid ?? [200]);
    if (valid.includes(answer.status)) ok += 1;
    else if (who === 'admin' || !NOT_THEIRS.includes(answer.status)) {
      faults.push(`${path} answered ${answer.status} ${text}`);
    }
    faults.push(...marksIn(w, text).map((mark) => `${path} holds ${mark}`));
  }
  return { faults, ok };
}

describe('the ways are all there are', () => {
  it('canary complete: every procedure of both contracts is in a way or is left out with a reason', () => {
    expect(gapsOf(contractPaths, LEFT_OUT)).toEqual([]);
    // What would be wrong is said.
    expect(gapsOf([...contractPaths, 'records.fresh'], LEFT_OUT)).toEqual([
      'records.fresh is in no way and has no reason',
    ]);
    expect(
      gapsOf(contractPaths, {
        ...LEFT_OUT,
        'records.list': 'answers no record data: it does',
        'nothing.*': 'answers no record data: there is none',
        'limits.*': 'later',
      }),
    ).toEqual([
      'records.list is in a way and is left out',
      'nothing.* names no procedure',
      'limits.* has no reason',
    ]);
  });

  it('canary complete: every procedure that reads, run by the colleague, answers nothing of it', async () => {
    const { faults, ok } = await runReads('colleague');
    expect(faults).toEqual([]);
    // Most of it is the colleague's to read: a run that was refused everywhere proves nothing.
    expect(ok).toBeGreaterThan(reads.length * 0.8);
  });

  it('canary complete: every procedure that reads, run by the admin, answers nothing of it', async () => {
    const { faults, ok } = await runReads('admin');
    expect(faults).toEqual([]);
    expect(ok).toBe(reads.length);
  });

  it('canary complete: the search finds each own label and value, and a way that looked nowhere fails', async () => {
    const all = [...w.own, w.removed];
    for (const { type, label, value, fieldId } of all) {
      expect(marksIn(w, `a ${label} b`), type).not.toEqual([]);
      expect(marksIn(w, `{"${fieldId}":1}`), type).not.toEqual([]);
      // `true` is no mark: the id of the field stands for it.
      if (type !== 'boolean') expect(marksIn(w, JSON.stringify(value)), type).not.toEqual([]);
    }
    const text = String(all[0]?.value);
    for (const form of ['hex', 'base64', 'base64url'] as const) {
      expect(marksIn(w, Buffer.from(`{"x":"${text}"}`).toString(form)), form).not.toEqual([]);
    }
    const ordinary = Object.values(w.plain).join(' ');
    expect(marksIn(w, ordinary)).toEqual([]);

    const judge = (parts: Part[]) => faultsOf(w, { who: 'colleague', parts });
    expect(judge([{ what: 'x', text: 'nothing', control: 'ordinary' }])).toHaveLength(1);
    expect(judge([{ what: 'x', text: 'ordinary' }])).toHaveLength(1);
    expect(judge([{ what: 'x', text: 'ordinary', control: 'ordinary' }])).toEqual([]);
    expect(judge([{ what: 'x', text: `ordinary ${text}`, control: 'ordinary' }])).toHaveLength(1);
    // A call that was refused proves nothing either, and one that must be refused has to be.
    const shown = { what: 'x', text: 'ordinary', control: 'ordinary' };
    const [no, yes] = ['{"status":404,"data":{}}', '{"status":200,"data":{}}'];
    expect(judge([shown, { what: 'y', text: no }])).toHaveLength(1);
    expect(judge([shown, { what: 'y', text: no, refused: 'always' }])).toEqual([]);
    expect(judge([shown, { what: 'y', text: yes, refused: 'always' }])).toHaveLength(1);
  });

  it('canary complete: the control of every way is a text that an empty answer does not hold', async () => {
    // Each way run where every call answers, and answers nothing: none of it may be enough.
    const nobody = (who: Who): Caller => ({
      ...callerOf(w, who),
      session: { cookie: '' },
      call: async () => ({ status: 200, data: {} }),
    });
    const still: string[] = [];
    for (const way of WAYS) {
      const [who = 'colleague'] = way.who ?? ['colleague'];
      let parts: Part[];
      try {
        parts = await way.run(w, nobody(who));
      } catch (error) {
        // The way itself stops at an answer that is not one.
        expect(String(error), way.name).toMatch(/undefined|answered \d{3}/);
        continue;
      }
      if (faultsOf(w, { who, parts }).length === 0) still.push(way.name);
      // What was answered: a mail or a file of somebody else may be there all the same.
      const enough = parts.filter(
        ({ text, control }) =>
          control !== undefined && text.startsWith('{"status"') && text.includes(control),
      );
      still.push(...enough.map(({ what, control }) => `${way.name}: ${what}: ${control}`));
    }
    expect(still).toEqual([]);
  });
});

// ---------- the owner of the fields ----------

describe('the member themselves', () => {
  it('canary own: the twelve values come back to the member, on the record they are on', async () => {
    const { sharedTypeId: typeId, recordId } = w.a.ids;
    const user = callerOf(w, 'user');
    const { data } = await user.call('personal.values.get', { typeId, recordIds: [recordId] });
    expect(data).toEqual({
      values: {
        [recordId]: Object.fromEntries(w.own.map(({ fieldId, value }) => [fieldId, value])),
      },
    });
    expect(new Set(w.own.map(({ type }) => type)).size).toBe(12);
    const listed = JSON.stringify(await user.call('personal.fields.list', { typeId }));
    const resolved = JSON.stringify(await user.call('config.resolved'));
    for (const { label } of w.own) {
      expect(listed).toContain(label);
      expect(resolved).toContain(label);
    }
  });

  it('canary own: not even the member is answered the value on a record that is gone, nor a removed field', async () => {
    const { sharedTypeId: typeId, recordId, tenantId } = w.a.ids;
    const user = callerOf(w, 'user');
    const recordIds = [recordId, w.lost.recordId];
    const { status, data } = await user.call('personal.values.get', { typeId, recordIds });
    expect(status).toBe(200);
    expect(Object.keys((data as { values: object }).values)).toEqual([recordId]);
    expect(JSON.stringify(data)).not.toContain(w.removed.fieldId);
    // Both are still kept.
    const kept = await rowsOf<{ record_id: string; data: Record<string, unknown> }>(
      tenantId,
      `select record_id, data from tenant.personal_values
        where tenant_id = $1::uuid and user_id = $2::uuid and record_id = any($3::uuid[])`,
      [tenantId, user.userId, recordIds],
    );
    const by = Object.fromEntries(kept.map((row) => [row.record_id, row.data]));
    expect(by[w.lost.recordId]).toEqual({ [w.lost.fieldId]: w.lost.value });
    expect(by[recordId]).toMatchObject({ [w.removed.fieldId]: w.removed.value });
  });
});

// ---------- no row for the admin ----------

describe('the audit list of the admin', () => {
  it('canary quiet: changes, a sweep and both erasures add no row, with any filter and no gap between pages', async () => {
    // In the other workspace: the erasures would take the canary away.
    const { b } = w;
    const { tenantId, spareId, sharedTypeId: typeId, host } = b.ids;
    const session = await signInAs(b.spareEmail, host);
    const admin = callerOf(w, 'stranger');
    const call = async <T>(path: string, input?: unknown): Promise<T> => {
      const { status, data } = await callAs(app, { host, cookie: session.cookie }, path, input);
      expect(status, `${path} ${JSON.stringify(data)}`).toBe(200);
      return data as T;
    };
    const record = async () =>
      call<{ id: string; version: number }>('records.create', {
        ...{ typeId, values: { [b.ids.nameFieldId]: 'quiet' } },
      });
    const [kept, gone, due] = [await record(), await record(), await record()];

    // The export writes a row that it was asked for, which is the admin's own.
    const filters = [...auditFilters(admin), { actorUserId: spareId }];
    const snapshot = async () => {
      const all: Record<string, string[]> = {};
      for (const filter of filters) {
        const key = JSON.stringify({ ...filter, from: undefined, to: undefined });
        const rows = await auditRows(admin, filter, 100);
        const own = (items: { id: string; action: string }[]) =>
          items.filter(({ action }) => action !== 'audit.export').map(({ id }) => id);
        all[`list ${key}`] = own(rows);
        // Small pages: each but the last is whole (`auditRows`), and together they are the list.
        expect(own(await auditRows(admin, filter, 7))).toEqual(own(rows));
        const file = await auditFile(w, admin, 'jsonl', filter);
        all[`export ${key}`] = own(
          file
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line)),
        );
      }
      return all;
    };
    const written = async () =>
      (
        await rowsOf<{ detail: { did?: string } }>(
          tenantId,
          `select a.detail from ${AUDIT_LOG_SOURCE} a
            where a.tenant_id = $1::uuid and a.action = 'personal.changed' order by a.id`,
          [tenantId],
        )
      ).map(({ detail }) => detail.did ?? 'changed');

    const remove = ({ id, version }: { id: string; version: number }) =>
      call('records.remove', { typeId, id, expectedVersion: version });
    const field = async () =>
      (
        await call<{ field: { id: string } }>('personal.fields.create', {
          ...{ typeId, type: 'text', label: `${w.mark} quiet`, commandId: crypto.randomUUID() },
        })
      ).field.id;
    const set = (recordId: string, id: string) =>
      call('personal.values.set', { typeId, recordId, values: { [id]: `${w.mark} quiet` } });
    await remove(gone);
    const before = await snapshot();
    const had = (await written()).length;
    expect(Object.values(before).some((ids) => ids.length > 7)).toBe(true);

    // What the member does, also through the assistant's own door.
    const first = await field();
    await set(kept.id, first);
    await set(due.id, first);
    const ctx = await contextOf(session, host);
    const values = { [first]: `${w.mark} asked` };
    expect(
      await runAction(
        ctx,
        'personal.values.set',
        { typeId, recordId: kept.id, values },
        'confirmed',
      ),
    ).toMatchObject({ ok: true });
    // A sweep that notes what is out of reach, and one that deletes it.
    await putOutOfReach(tenantId, typeId, due.id);
    const t = { tenantId, db: b.db, member: spareId };
    expect((await runSweep(t, { now: new Date(Date.now() + 2 * DAY) })).outcome).toBe('done');
    expect((await runSweep(t, { now: new Date(Date.now() + 40 * DAY) })).outcome).toBe('done');
    await erasePersonalOnRecord(tenantId, typeId, kept.id);
    await forgetPersonal(tenantId, spareId);

    const did = (await written()).slice(had);
    expect(did.filter((what) => what === 'changed')).toHaveLength(4);
    expect(did).toEqual(expect.arrayContaining(['mark', 'delete', 'stamp', 'forget']));
    expect(await snapshot()).toEqual(before);
  });
});

/** Puts the values of the record on one that never was: out of reach for everybody. */
async function putOutOfReach(tenantId: string, typeId: string, recordId: string): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `update tenant.personal_values set record_id = $4::uuid
        where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
      [tenantId, typeId, recordId, newId()],
    );
    await c.query('commit');
  });
}

// ---------- logs, error reports, other tables ----------

describe('what is written beside the answers', () => {
  it('canary log: changes, refusals and a failure of the member leave nothing in lines and reports', async () => {
    const { sharedTypeId: typeId, recordId, tenantId } = w.a.ids;
    const user = callerOf(w, 'user');
    const [first] = w.own;
    const values = (value: unknown) => ({
      ...{ typeId, recordId, values: { [first?.fieldId as string]: value } },
    });
    const label = `${w.mark} label text`;
    const lines = consoleLines.length;
    const statuses = [
      await user.call('personal.values.set', values(first?.value)),
      await user.call('personal.values.set', values(w.mark.repeat(400))),
      await user.call('personal.values.set', { ...values(w.mark), recordId: w.lost.recordId }),
      await user.call('personal.fields.update', { id: first?.fieldId, label }),
      await user.call('personal.fields.update', { id: first?.fieldId, label: label.repeat(9) }),
    ].map(({ status }) => status);
    // The change breaks inside its transaction, with the value in its hands.
    const drop = registerPreCommitCheck(async (change) => {
      if (change.action === 'personal.changed' && change.object.id === user.userId) {
        throw new Error('the canary change breaks');
      }
    });
    try {
      statuses.push((await user.call('personal.values.set', values(first?.value))).status);
    } finally {
      drop();
    }
    expect(statuses).toEqual([200, 422, 404, 200, 422, 500]);
    console.log(LINE);
    expect(reports.join('\n')).toContain('the canary change breaks');
    expect(consoleLines.slice(lines).join('\n')).toContain(LINE);
    expect(marksIn(w, [...consoleLines, ...streamWrites, ...reports].join('\n'))).toEqual([]);
    expect(tenantId).toBe(w.a.ids.tenantId);
  });

  it('canary log: no other table of the workspace holds any of it, and the two of the own fields do', async () => {
    const tables = await tenantRows(w.a.ids.tenantId);
    const holding = tables.filter(({ text }) => marksIn(w, text).length > 0);
    expect(holding.map(({ table }) => table).sort()).toEqual([
      'personal_fields',
      'personal_values',
    ]);
    // The control: the ordinary value is in the record, its history and more.
    const plain = w.plain[w.a.ids.tenantId] as string;
    const ordinary = tables.filter(({ text }) => text.includes(plain)).map(({ table }) => table);
    expect(ordinary.length).toBeGreaterThan(2);
  });

  it('canary log: nothing outside the tables of the workspaces holds any of it: jobs, sign-in, platform', async () => {
    // Every schema but the tenant's, as the superuser, whatever other files make or drop meanwhile.
    const elsewhere = await otherSchemas(rootsOf(w.mark), [w.a.ids.tenantId]);
    expect(elsewhere.filter(({ suspects }) => suspects.length > 0).map((t) => t.table)).toEqual([]);
    // The control: the workspace itself is found, in more than one table.
    expect(elsewhere.filter(({ control }) => control > 0).length).toBeGreaterThan(1);
  });

  it('canary log: the lines, the writes and the error reports of the whole run hold none of it', () => {
    console.log(LINE);
    process.stderr.write(`${LINE}\n`);
    expect(consoleLines.join('\n')).toContain(LINE);
    expect(streamWrites.join('')).toContain(LINE);
    for (const said of [consoleLines, streamWrites, reports]) {
      expect(marksIn(w, said.join('\n'))).toEqual([]);
    }
  });
});
