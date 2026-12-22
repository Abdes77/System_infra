// `workflows.check` (docs/design/part-08.md 2.24, 2.26, 4.3; T08CS08): the detail of a body's
// problems against the caller's draft, with the types and fields hidden from the caller answered
// exactly like ones that do not exist, and the feature keys the body needs that are off. The
// caller's rights are their published ones: a preview header that shows a wider draft role
// changes nothing.
import { join } from 'node:path';
import type { ConfigStack } from '@erp/config';
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { grantsOf } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { workflowCheck } from '../../src/procedures/workflows.ts';
import type { PublishHolder } from '../../src/workflows/publish-check.ts';
import { type GrantSet, type GrantWorkspace, grantWorkspace } from '../permissions/support.ts';
import { AMOUNT, COMPANY, DEAL, LIMITED_ROLE, objectOf, STAGE } from '../procedures/support.ts';

const CORE = 'workflows.core';
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const seedActor = { userId: null, staffId: null, requestId: 'workflows-check-test' };

interface Issue {
  path: string;
  code: string;
  from?: number;
  to?: number;
  message?: string;
}
interface Answer {
  issues: Issue[];
  features: string[];
}

/** A record workflow with one step: a condition (`when`) or an update of the trigger record. */
function recordBody(
  options: {
    typeId?: string;
    fields?: string[];
    when?: string;
    values?: Record<string, string>;
    step?: string;
  } = {},
) {
  const step = options.step ?? newId();
  const { typeId = DEAL, fields = [STAGE], when = 'probability > 10', values } = options;
  return {
    name: { en: 'Check me' },
    enabled: true,
    trigger: { kind: 'record', typeId, on: ['updated'], fields },
    runAs: { kind: 'trigger' },
    start: step,
    steps: [
      values === undefined
        ? { id: step, type: 'condition', when: { formula: when } }
        : {
            id: step,
            type: 'updateRecord',
            target: { kind: 'trigger' },
            values: Object.fromEntries(
              Object.entries(values).map(([field, formula]) => [field, { formula }]),
            ),
          },
    ],
  };
}

let g: GrantWorkspace;
/** No `workflows.core`. */
let off: GrantWorkspace;

beforeAll(async () => {
  g = await grantWorkspace({ features: { [CORE]: true } });
  off = await grantWorkspace();
}, 300_000);
afterAll(async () => {
  for (const w of [g, off]) await w?.discard();
});

/** The mover holds the roles of `sets` and reads deals without their amount (`LIMITED_ROLE`). */
async function hold(w: GrantWorkspace, sets: GrantSet[]) {
  await setUserRoles(w.ws.db, seedActor, w.ws.mover.userId, [
    ...sets.map((s) => w.roleOf[s]),
    LIMITED_ROLE,
  ]);
}

/** `workflows.check` as the mover of `w`. */
async function check(
  w: GrantWorkspace,
  body: unknown,
  options: { id?: string; headers?: Record<string, string> } = {},
) {
  return w.call(
    w.ws.mover,
    'workflows.check',
    { id: options.id ?? newId(), body },
    options.headers,
  );
}

/** The answer of a call that must succeed. */
async function answered(body: unknown, options: Parameters<typeof check>[2] = {}) {
  const res = await check(g, body, options);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Answer;
}

/** Applies operations to the draft through the store itself: the seed of a case. */
async function seedDraft(ops: unknown[]) {
  const draft = await getDraft(g.ws.db);
  await applyDraftOps(g.ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: ops as never });
}

describe('workflows.check: who may ask', () => {
  it('without config.edit.workflows: FORBIDDEN', async () => {
    for (const sets of [['none'], ['config.edit.pages'], ['config.publish']] as GrantSet[][]) {
      await hold(g, sets);
      const res = await check(g, recordBody());
      expect(res.status, `${sets.join()} ${JSON.stringify(res.data)}`).toBe(403);
      expect(res.data, sets.join()).toMatchObject({ code: 'FORBIDDEN' });
    }
  });

  it('without workflows.core: NOT_FOUND, for config.edit.workflows and for customize', async () => {
    await hold(off, ['config.edit.workflows']);
    const res = await check(off, recordBody());
    expect(res.status, JSON.stringify(res.data)).toBe(404);
    const admin = await off.call(off.ws.members.admin, 'workflows.check', {
      id: newId(),
      body: recordBody(),
    });
    expect(admin.status, JSON.stringify(admin.data)).toBe(404);
  });

  it('refuses an id that is not a lower-case UUID', async () => {
    await hold(g, ['config.edit.workflows']);
    const res = await check(g, recordBody(), { id: newId().toUpperCase() });
    expect(res.status, JSON.stringify(res.data)).toBe(400);
  });
});

describe('workflows.check: the answer', () => {
  beforeAll(async () => {
    await hold(g, ['config.edit.workflows']);
  });

  it('a valid body: no issues and no missing feature, for config.edit.workflows and customize', async () => {
    expect(await answered(recordBody())).toEqual({ issues: [], features: [] });
    const admin = await g.call(g.ws.members.admin, 'workflows.check', {
      id: newId(),
      body: recordBody(),
    });
    expect(admin.status, JSON.stringify(admin.data)).toBe(200);
    expect(admin.data).toEqual({ issues: [], features: [] });
  });

  it('a type error gives its step path and character positions', async () => {
    const step = newId();
    const formula = 'probability > "ten"';
    const { issues } = await answered(recordBody({ step, when: formula }));
    expect(issues.length, JSON.stringify(issues)).toBeGreaterThan(0);
    for (const issue of issues) {
      expect(issue.path).toBe(`steps.${step}.when`);
      expect(issue.code).not.toBe('unknown_name');
      expect(typeof issue.from).toBe('number');
      expect(typeof issue.to).toBe('number');
      expect(issue.from as number).toBeGreaterThanOrEqual(0);
      expect(issue.to as number).toBeGreaterThan(issue.from as number);
      expect(issue.to as number).toBeLessThanOrEqual(formula.length);
    }
  });

  it('a field hidden from the caller in a formula is answered like one that does not exist', async () => {
    const step = newId();
    // `zzzzzz` has the length of `amount`, so even the positions must be the same.
    const hidden = await answered(recordBody({ step, when: 'amount > 0' }));
    const absent = await answered(recordBody({ step, when: 'zzzzzz > 0' }));
    expect(hidden).toEqual(absent);
    expect(hidden.issues).toContainEqual({
      path: `steps.${step}.when`,
      code: 'unknown_name',
      from: 0,
      to: 6,
    });
    // A field the caller sees with the same formula is known.
    expect(await answered(recordBody({ step, when: 'probability > 0' }))).toEqual({
      issues: [],
      features: [],
    });
  });

  it('a field hidden from the caller in trigger.fields is answered like one that does not exist', async () => {
    const step = newId();
    const hidden = await answered(recordBody({ step, fields: [STAGE, AMOUNT] }));
    const absent = await answered(recordBody({ step, fields: [STAGE, newId()] }));
    expect(hidden).toEqual(absent);
    expect(hidden).toEqual({
      issues: [{ path: 'trigger.fields.1', code: 'missing_ref' }],
      features: [],
    });
  });

  it("a field hidden from the caller as a key of a step's values is answered like one that does not exist", async () => {
    const step = newId();
    const ghost = newId();
    // A text and a number: a field the caller saw would have its type checked against both.
    for (const formula of ['"x"', '1']) {
      const hidden = await answered(recordBody({ step, values: { [AMOUNT]: formula } }));
      const absent = await answered(recordBody({ step, values: { [ghost]: formula } }));
      const shown = JSON.stringify(hidden).replaceAll(AMOUNT, '<field>');
      expect(shown, formula).toBe(JSON.stringify(absent).replaceAll(ghost, '<field>'));
      expect(hidden.issues, formula).toEqual([
        { path: `steps.${step}.values.${AMOUNT}`, code: 'missing_ref' },
      ]);
    }
  });

  it('a trigger on a type the caller cannot read is answered like one on a type that does not exist', async () => {
    const step = newId();
    const hidden = await answered(
      recordBody({ step, typeId: COMPANY, fields: [COMPANY_NAME], when: 'name = "a"' }),
    );
    const absent = await answered(
      recordBody({ step, typeId: newId(), fields: [newId()], when: 'name = "a"' }),
    );
    expect(hidden).toEqual(absent);
    expect(hidden.issues).toEqual([
      { path: `steps.${step}.when`, code: 'unknown_name', from: 0, to: 4 },
      { path: 'trigger.fields.0', code: 'missing_ref' },
      { path: 'trigger.typeId', code: 'missing_ref' },
      { path: 'trigger.typeId', code: 'trigger_needs_type' },
    ]);
  });

  it('a field only the draft has is known', async () => {
    await g.discard();
    const field = newId();
    await seedDraft([
      {
        op: 'add',
        object: {
          id: field,
          kind: 'field',
          key: 'x_draft_note',
          body: { typeId: DEAL, type: 'text', name: { en: 'Draft note' }, order: 990 },
        },
      },
    ]);
    try {
      const body = recordBody({ fields: [field], when: 'x_draft_note = "a"' });
      expect(await answered(body)).toEqual({ issues: [], features: [] });
    } finally {
      await g.discard();
    }
    // Without the draft, the same body names nothing.
    const { issues } = await answered(recordBody({ fields: [field], when: 'x_draft_note = "a"' }));
    expect(issues.map((i) => [i.path, i.code])).toContainEqual(['trigger.fields.0', 'missing_ref']);
  });

  it('names the feature keys the body needs that are off, and run_as_required', async () => {
    const step = newId();
    const body = {
      name: { en: 'Hourly' },
      enabled: true,
      trigger: { kind: 'schedule', every: 'hour', minute: 5, timeZone: 'UTC' },
      runAs: { kind: 'role', roleId: LIMITED_ROLE },
      start: step,
      steps: [{ id: step, type: 'condition', when: { formula: '1 = 1' } }],
    };
    expect(await answered(body)).toEqual({ issues: [], features: ['workflows.schedule'] });
    const asTrigger = await answered({ ...body, runAs: { kind: 'trigger' } });
    expect(asTrigger).toEqual({
      issues: [{ path: 'runAs', code: 'run_as_required' }],
      features: ['workflows.schedule'],
    });
    const ghostRole = await answered({ ...body, runAs: { kind: 'role', roleId: newId() } });
    expect(ghostRole.issues).toEqual([{ path: 'runAs.roleId', code: 'missing_ref' }]);
  });

  it('a broken shape answers its issues, never an error', async () => {
    for (const body of [null, 'a workflow', 5, [], {}, { ...recordBody(), steps: 'none' }]) {
      const { issues, features } = await answered(body);
      expect(issues.length, JSON.stringify(body)).toBeGreaterThan(0);
      for (const issue of issues) {
        expect(typeof issue.path).toBe('string');
        expect(typeof issue.code).toBe('string');
      }
      expect(features).toEqual([]);
    }
    const { issues } = await answered({ ...recordBody(), trigger: { kind: 'record' } });
    expect(issues.length).toBeGreaterThan(0);
  });

  it('is the same with a preview header that shows a wider draft role', async () => {
    await hold(g, ['config.edit.workflows', 'config.publish']);
    await g.discard();
    const step = newId();
    const body = recordBody({ step, fields: [AMOUNT], when: 'amount > 0' });
    const plain = await answered(body);
    // The draft gives the caller's own role every right on deals and companies.
    const all = { allow: true };
    const rule = { read: all, create: all, update: all, delete: all };
    await seedDraft([
      {
        op: 'update',
        id: LIMITED_ROLE,
        body: {
          name: { en: 'Limited in the draft' },
          grants: {},
          rules: { [DEAL]: rule, [COMPANY]: rule },
        },
      },
    ]);
    try {
      // The control: the preview really is in effect (the draft's name of the role is resolved
      // with the header, not without), so the equal answers below prove something; the wider role
      // opens no company to it (T12DS06a).
      const nameOfRole = async (headers: Record<string, string>) => {
        const res = await g.call(g.ws.mover, 'config.resolved', undefined, headers);
        const { roles } = (res.data as { config: { roles: { id: string; name: unknown }[] } })
          .config;
        return roles.find((r) => r.id === LIMITED_ROLE)?.name;
      };
      expect(await nameOfRole({})).toEqual({ en: 'Limited' });
      const companies = { typeId: COMPANY };
      expect((await g.call(g.ws.mover, 'records.list', companies)).status).not.toBe(200);
      for (const value of ['1', 'live']) {
        const headers = { [PREVIEW_HEADER]: value };
        expect(await nameOfRole(headers), value).toEqual({ en: 'Limited in the draft' });
        const list = await g.call(g.ws.mover, 'records.list', companies, headers);
        expect(list.status, `${value} ${JSON.stringify(list.data)}`).toBe(403);
      }
      for (const value of ['1', 'live']) {
        const previewed = await answered(body, { headers: { [PREVIEW_HEADER]: value } });
        expect(previewed, value).toEqual(plain);
      }
      expect(plain.issues).toEqual([
        { path: `steps.${step}.when`, code: 'unknown_name', from: 0, to: 6 },
        { path: 'trigger.fields.0', code: 'missing_ref' },
      ]);
    } finally {
      await g.discard();
      await hold(g, ['config.edit.workflows']);
    }
  });
});

// ---------- the handler's logic, without the request path ----------

const crm = readTemplate(join(templatesDir, 'crm')) as {
  id: string;
  doc: { schemaVersion: number; objects: unknown[] };
};
const allow = { allow: true };
/** Reads and changes deals with the amount hidden; nothing else. */
const holder = {
  policy: {
    types: {
      [DEAL]: { read: allow, create: allow, update: allow, delete: allow, hidden: [AMOUNT] },
    },
  },
  grants: grantsOf([]),
} as unknown as PublishHolder;

describe('workflowCheck', () => {
  const W = newId();
  const step = newId();
  const templateBody = recordBody({ step, fields: [AMOUNT], when: 'amount = amount' });
  const stack = (tenantObjects: unknown[] = []): ConfigStack => ({
    layers: [
      {
        templateId: crm.id,
        version: 1,
        doc: {
          ...crm.doc,
          objects: [
            ...crm.doc.objects,
            { id: W, kind: 'workflow', key: 'x_template_flow', rev: 1, body: templateBody },
          ],
        },
      },
    ],
    doc: { schemaVersion: 1, objects: tenantObjects },
  });
  const run = (id: string, body: unknown, draft = stack()) =>
    workflowCheck({ id, body, draft, holder, features: [CORE] });
  const hiddenIssues = [
    { path: `steps.${step}.when`, code: 'unknown_name', from: 0, to: 6 },
    { path: 'trigger.fields.0', code: 'missing_ref' },
  ];

  it('exempts a template workflow the tenant did not change, as publishing does', () => {
    expect(run(W, templateBody)).toEqual({ issues: [], features: [] });
  });

  it('checks a changed template workflow, an unknown id and a tenant entry against the rights', () => {
    const changed = { ...templateBody, name: { en: 'Changed' } };
    expect(run(W, changed).issues).toEqual(hiddenIssues);
    // An id the draft does not hold is a new workflow, whatever it is.
    expect(run(newId(), templateBody).issues).toEqual(hiddenIssues);
    // The tenant's own entry of the workflow (here its whole body) is the tenant's work.
    const own = stack([
      { id: W, kind: 'workflow', key: 'x_template_flow', rev: 2, body: templateBody },
    ]);
    expect(run(W, templateBody, own).issues).toEqual(hiddenIssues);
  });

  it('checks staff (no holder) against the whole draft schema, as publishing does', () => {
    const changed = { ...templateBody, name: { en: 'Changed' } };
    const draft = stack();
    expect(
      workflowCheck({ id: newId(), body: changed, draft, holder: null, features: [CORE] }),
    ).toEqual({ issues: [], features: [] });
  });

  it('answers a type whose entry does not allow reading exactly as one that does not exist', () => {
    const deny = { allow: false };
    const types = (holder.policy as { types: Record<string, unknown> }).types;
    /** Creates companies but may not read them: an entry for the type whose read refuses. */
    const createOnly = {
      policy: {
        types: {
          ...types,
          [COMPANY]: {
            read: deny,
            create: allow,
            update: deny,
            delete: deny,
            hidden: [],
            readonly: [],
          },
        },
      },
      grants: grantsOf([]),
    } as unknown as PublishHolder;
    const s = newId();
    const on = (typeId: string, fieldId: string, who: PublishHolder) =>
      workflowCheck({
        id: W,
        body: recordBody({ step: s, typeId, fields: [fieldId], when: 'name = "x"' }),
        draft: stack(),
        holder: who,
        features: [CORE],
      });
    const unreadable = on(COMPANY, COMPANY_NAME, createOnly);
    expect(unreadable).toEqual(on(newId(), newId(), createOnly));
    expect(unreadable.issues.map((i) => [i.path, i.code])).toEqual([
      [`steps.${s}.when`, 'unknown_name'],
      ['trigger.fields.0', 'missing_ref'],
      ['trigger.typeId', 'missing_ref'],
      ['trigger.typeId', 'trigger_needs_type'],
    ]);
    // With reading allowed the same body has no issue.
    const reads = {
      ...createOnly,
      policy: { types: { ...types, [COMPANY]: { ...types[DEAL as string], hidden: [] } } },
    } as unknown as PublishHolder;
    expect(on(COMPANY, COMPANY_NAME, reads).issues).toEqual([]);
  });

  it('answers a body that is not JSON-shaped with its shape issues', () => {
    expect(run(newId(), undefined).issues.length).toBeGreaterThan(0);
  });
});
