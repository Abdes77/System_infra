// The patch units of a workflow (T08CS03, docs/design/part-08.md 4.3; part 4, 3.2 and 3.4): every
// top-level member of the body is one unit, `steps` is one unit per step id (its existence and the
// whole step) and `start` is a unit of its own. The exact patch of hand-written changes, the
// shape check, where `applyPatch` puts a step, and upgrades with `planUpgrade` on the apps template:
// template and tenant changed different steps (both kept), the same step (`both`), and a step the
// template removed (`gone`). Every body here, and every body an upgrade gives with its defaults, is
// a valid workflow (`treeIssues` finds nothing), also on generated edits.
import { treeIssues } from '@erp/workflow';
import { describe, expect, it } from 'vitest';
import {
  applyPatch,
  type ConfigDoc,
  type ConfigLayer,
  diffBody,
  effectiveConfig,
  isObjectPatch,
  type ObjectBody,
  type ObjectPatch,
  planUpgrade,
  rebasePatch,
  stackIssues,
} from '../src/index.ts';
import { fixture, id } from './contract/helpers.ts';
import { canon, deepFreeze, edit, focusOf, genBody, Rng } from './gen.ts';

type Obj = Record<string, unknown>;
type Step = Obj & { id: string };
type Workflow = Obj & { start?: string; steps: Step[] };

const APPS = id('a004');
const WORKFLOW = id('3901');
const S1 = id('3911');
const S2 = id('3912');
const S3 = id('3913');
const S4 = id('3914');
const AGENT = id('3502');
const ADMIN = id('3501');

const step = (n: string, members: Obj): Step => ({ id: id(n), ...members }) as Step;
const notify = (n: string, title: string, more: Obj = {}): Step =>
  step(n, {
    type: 'notify',
    to: { roles: [AGENT] },
    title: { en: title },
    record: 'trigger',
    ...more,
  });

/**
 * The base: S1 tells the agents, S2 asks an admin to approve; approved goes on to S3 (wait four
 * hours), rejected to S4 (tell the agents).
 */
const BASE: Workflow = deepFreeze({
  name: { en: 'Tell agents about new tickets' },
  description: { en: 'Every agent hears of a ticket as soon as it is created.' },
  enabled: true,
  trigger: { kind: 'record', typeId: id('3101'), on: ['created'] },
  runAs: { kind: 'trigger' },
  start: S1,
  steps: [
    notify('3911', '{actor} created {record}', { next: S2 }),
    step('3912', {
      type: 'approval',
      approvers: { roles: [ADMIN] },
      mode: 'any',
      title: { en: 'Approve {record}' },
      approved: S3,
      rejected: S4,
    }),
    step('3913', { type: 'wait', hours: 4 }),
    notify('3914', '{record} was rejected'),
  ],
});

const copy = (b: Workflow): Workflow => structuredClone(b) as Workflow;
const body = (b: Obj) => b as unknown as ObjectBody<'workflow'>;
const stepOf = (b: Workflow, sid: string): Step => b.steps.find((s) => s.id === sid) as Step;
/** A copy of `b` with the step `sid` changed by `members` (undefined removes a member). */
function withStep(b: Workflow, sid: string, members: Obj): Workflow {
  const out = copy(b);
  out.steps = out.steps.map((s) => {
    if (s.id !== sid) return s;
    const changed: Obj = { ...s, ...members };
    for (const k of Object.keys(members)) if (members[k] === undefined) delete changed[k];
    return changed as Step;
  });
  return out;
}

/** The patch of `edited` over `base`, which gives `edited` back and has the shape of a patch. */
function patchOf(base: Workflow, edited: Workflow): ObjectPatch | null {
  const patch = diffBody('workflow', body(base), body(edited));
  expect(patch === null || isObjectPatch('workflow', patch)).toBe(true);
  const applied = applyPatch('workflow', body(base), patch);
  expect(applied.skipped).toEqual([]);
  expect(canon(applied.body)).toBe(canon(edited));
  return patch;
}

describe('the patch of a changed workflow: a unit per step, `start` and every other member whole', () => {
  it('the base is a valid workflow', () => {
    expect(treeIssues(BASE)).toEqual([]);
  });

  it('a step added: the step whole, and the step that now names it', () => {
    const added = step('3921', { type: 'wait', hours: 2 });
    const edited = withStep(BASE, S3, { next: added.id });
    edited.steps.push(added);
    expect(treeIssues(edited)).toEqual([]);
    expect(patchOf(BASE, edited)).toEqual({
      set: {
        [`/steps/${S3}`]: { id: S3, type: 'wait', hours: 4, next: added.id },
        [`/steps/${added.id}`]: added,
      },
    });
  });

  it('a step removed: unset, and the step that named it', () => {
    const edited = withStep(BASE, S2, { approved: undefined });
    edited.steps = edited.steps.filter((s) => s.id !== S3);
    expect(treeIssues(edited)).toEqual([]);
    const s2 = { ...stepOf(BASE, S2) };
    delete s2.approved;
    expect(patchOf(BASE, edited)).toEqual({
      set: { [`/steps/${S2}`]: s2 },
      unset: [`/steps/${S3}`],
    });
  });

  it('a step changed: that step whole, where it stands', () => {
    const edited = withStep(BASE, S4, { title: { en: '{record} was turned down' } });
    expect(patchOf(BASE, edited)).toEqual({
      set: { [`/steps/${S4}`]: notify('3914', '{record} was turned down') },
    });
    expect(
      applyPatch('workflow', body(BASE), patchOf(BASE, edited)).body.steps.map((s) => s.id),
    ).toEqual([S1, S2, S3, S4]);
  });

  it('`start` moved to a new first step: `/start` and the new step', () => {
    const first = step('3922', { type: 'wait', hours: 1, next: S1 });
    const edited = { ...copy(BASE), start: first.id, steps: [...copy(BASE).steps, first] };
    expect(treeIssues(edited)).toEqual([]);
    expect(patchOf(BASE, edited)).toEqual({
      set: { '/start': first.id, [`/steps/${first.id}`]: first },
    });
  });

  it('two members: each whole', () => {
    const edited = {
      ...copy(BASE),
      name: { en: 'New tickets', de: 'Neue Tickets' },
      enabled: false,
    };
    expect(patchOf(BASE, edited)).toEqual({
      set: { '/enabled': false, '/name': { en: 'New tickets', de: 'Neue Tickets' } },
    });
    const less = copy(BASE);
    delete less.description;
    expect(patchOf(BASE, less)).toEqual({ unset: ['/description'] });
  });

  it('steps in another order, or a new step before an old one: `/steps` whole', () => {
    const swapped = copy(BASE);
    swapped.steps = [
      swapped.steps[1],
      swapped.steps[0],
      swapped.steps[2],
      swapped.steps[3],
    ] as Step[];
    expect(patchOf(BASE, swapped)).toEqual({ set: { '/steps': swapped.steps } });

    const first = step('3922', { type: 'wait', hours: 1, next: S1 });
    const before = { ...copy(BASE), start: first.id, steps: [first, ...copy(BASE).steps] };
    expect(patchOf(BASE, before)).toEqual({ set: { '/start': first.id, '/steps': before.steps } });
  });

  it('two new steps go after the others in id order; in another order `/steps` is whole', () => {
    const a = step('3931', { type: 'wait', hours: 1 });
    const b = step('3932', { type: 'wait', hours: 2 });
    const inOrder = withStep(withStep(BASE, S3, { next: a.id }), S4, { next: b.id });
    inOrder.steps.push(a, b);
    expect(Object.keys(patchOf(BASE, inOrder)?.set ?? {}).sort()).toEqual(
      [S3, S4, a.id, b.id].map((s) => `/steps/${s}`).sort(),
    );
    const reversed = { ...inOrder, steps: [...inOrder.steps.slice(0, 4), b, a] };
    expect(patchOf(BASE, reversed)).toEqual({ set: { '/steps': reversed.steps } });
  });

  it('no difference is no patch', () => {
    expect(diffBody('workflow', body(BASE), body(copy(BASE)))).toBeNull();
  });
});

describe('the shape of a workflow patch and where applyPatch puts a step', () => {
  it('a step path names a lower-case UUID and its value is that step', () => {
    const s = notify('3921', 'x');
    expect(isObjectPatch('workflow', { set: { [`/steps/${s.id}`]: s } })).toBe(true);
    expect(isObjectPatch('workflow', { unset: [`/steps/${s.id}`, '/description'] })).toBe(true);
    expect(isObjectPatch('workflow', { set: { '/steps': [s], '/start': s.id } })).toBe(true);
    expect(isObjectPatch('workflow', { set: { '/steps/S1': { ...s, id: 'S1' } } })).toBe(false);
    expect(isObjectPatch('workflow', { set: { [`/steps/${s.id.toUpperCase()}`]: s } })).toBe(false);
    expect(isObjectPatch('workflow', { set: { [`/steps/${s.id}`]: { ...s, id: S1 } } })).toBe(
      false,
    );
    expect(isObjectPatch('workflow', { set: { [`/steps/${s.id}`]: 5 } })).toBe(false);
    expect(isObjectPatch('workflow', { set: { [`/steps/${s.id}/title`]: { en: 'x' } } })).toBe(
      false,
    );
    expect(isObjectPatch('workflow', { set: { '/name/en': 'x' } })).toBe(false);
    expect(isObjectPatch('page', { set: { [`/steps/${s.id}`]: s } })).toBe(false);
  });

  it('a changed step stays where it stands, a new one goes last, a removed one goes', () => {
    const s = notify('3921', 'new');
    const { body: out, skipped } = applyPatch('workflow', body(BASE), {
      set: {
        [`/steps/${s.id}`]: s,
        [`/steps/${S1}`]: { ...stepOf(BASE, S1), name: { en: 'First' } },
      },
      unset: [`/steps/${S4}`],
    });
    expect(skipped).toEqual([]);
    expect(out.steps.map((x) => x.id)).toEqual([S1, S2, S3, s.id]);
    expect(out.steps[0]?.name).toEqual({ en: 'First' });
    // Removing a step that is not there changes nothing and is not skipped.
    expect(applyPatch('workflow', body(BASE), { unset: [`/steps/${id('3999')}`] })).toEqual({
      body: BASE,
      skipped: [],
    });
  });

  it('a step written where `steps` is not a list is skipped; the body is not changed', () => {
    const odd = { ...copy(BASE), steps: 5 } as unknown as ObjectBody<'workflow'>;
    const s = notify('3921', 'new');
    expect(applyPatch('workflow', odd, { set: { [`/steps/${s.id}`]: s } })).toEqual({
      body: odd,
      skipped: [`/steps/${s.id}`],
    });
  });
});

// ---------- upgrades on the apps template ----------

const v2 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
  'apps-template-v2',
  'v2',
);
/** The apps template with its workflow as `wf` at `rev`. */
function appsWith(version: number, wf: Workflow, rev: number): ConfigLayer {
  const doc = structuredClone(v2.doc);
  doc.objects = doc.objects.map((o) =>
    o.id === WORKFLOW ? ({ ...o, rev, body: copy(wf) } as unknown as typeof o) : o,
  );
  return { templateId: APPS, version, doc };
}
const FROM = appsWith(2, BASE, 1);
/** The tenant's patch of the workflow over `FROM`. */
const tenantDoc = (patch: ObjectPatch | null): ConfigDoc =>
  ({
    schemaVersion: 2,
    objects: [
      {
        id: WORKFLOW,
        kind: 'workflow',
        key: 'new_ticket_alert',
        rev: 1,
        base: { layer: APPS, rev: 1 },
        patch,
      },
    ],
  }) as unknown as ConfigDoc;

/** Plans the upgrade from `FROM` to the template body `theirs`; checks the stacks are valid. */
function upgrade(mine: Workflow, theirs: Workflow, choices?: Record<string, 'template' | 'drop'>) {
  const patch = patchOf(BASE, mine);
  expect(treeIssues(mine)).toEqual([]);
  expect(treeIssues(theirs)).toEqual([]);
  const doc = tenantDoc(patch);
  const target = appsWith(3, theirs, 2);
  expect(stackIssues({ layers: [FROM], doc })).toEqual([]);
  expect(stackIssues({ layers: [target], doc: { schemaVersion: 2, objects: [] } })).toEqual([]);
  const plan = planUpgrade(
    { layers: [FROM], doc },
    target,
    choices ? { [WORKFLOW]: choices } : undefined,
  );
  const item = plan.items.find((i) => i.id === WORKFLOW);
  const live = effectiveConfig({ layers: [target], doc: plan.doc }).objects.find(
    (o) => o.id === WORKFLOW,
  )?.body as unknown as Workflow;
  const units = (item?.units ?? []).map((u) => [u.unit, u.status, u.take]);
  return { plan, item, live, units };
}

describe('an upgrade of a workflow the tenant patched (part 4, 3.4)', () => {
  it('template and tenant changed different steps: both are kept, status tenant', () => {
    // The tenant waits longer and adds a step after the wait; the template retitles S4 and adds a
    // step after it.
    const mine = withStep(BASE, S3, { hours: 8, next: id('3921') });
    mine.steps.push(notify('3921', 'Still waiting on {record}'));
    const theirs = withStep(BASE, S4, { title: { en: '{record} was declined' }, next: id('3931') });
    theirs.steps.push(step('3931', { type: 'wait', hours: 24 }));
    const { plan, item, live, units } = upgrade(mine, theirs);
    expect(plan.issues).toEqual([]);
    expect(item).toMatchObject({
      kind: 'workflow',
      key: 'new_ticket_alert',
      change: 'merged',
      fromRev: 1,
      toRev: 2,
    });
    expect(units).toEqual([
      [`/steps/${S3}`, 'tenant', 'tenant'],
      [`/steps/${id('3921')}`, 'tenant', 'tenant'],
    ]);
    expect(live.steps.map((s) => s.id)).toEqual([S1, S2, S3, S4, id('3931'), id('3921')]);
    expect(stepOf(live, S3)).toEqual(stepOf(mine, S3));
    expect(stepOf(live, S4)).toEqual(stepOf(theirs, S4));
    expect(stepOf(live, id('3931'))).toEqual(stepOf(theirs, id('3931')));
    expect(treeIssues(live)).toEqual([]);
    // The rewritten entry is based on the new version and its rev is one higher.
    const entry = plan.doc.objects.find((o) => o.id === WORKFLOW) as unknown as Obj;
    expect(entry).toMatchObject({ rev: 2, base: { layer: APPS, rev: 2 } });
    expect(entry.patch).toEqual({
      set: {
        [`/steps/${S3}`]: stepOf(mine, S3),
        [`/steps/${id('3921')}`]: stepOf(mine, id('3921')),
      },
    });
  });

  it('template and tenant changed the same step: both, the tenant keeps it; staff may give it up', () => {
    const mine = withStep(BASE, S2, { mode: 'all' });
    const theirs = withStep(BASE, S2, { title: { en: 'Please approve {record}' } });
    const { plan, item, live, units } = upgrade(mine, theirs);
    expect(plan.issues).toEqual([]);
    expect(units).toEqual([[`/steps/${S2}`, 'both', 'tenant']]);
    expect(item?.units?.[0]).toMatchObject({
      base: stepOf(BASE, S2),
      template: stepOf(theirs, S2),
      tenant: stepOf(mine, S2),
    });
    expect(stepOf(live, S2)).toEqual(stepOf(mine, S2));
    expect(treeIssues(live)).toEqual([]);

    const given = upgrade(mine, theirs, { [`/steps/${S2}`]: 'template' });
    expect(given.units).toEqual([[`/steps/${S2}`, 'both', 'template']]);
    expect(canon(given.live)).toBe(canon(theirs));
  });

  it('a step the template removed while the tenant changed it is gone: kept as the tenant’s own, or dropped', () => {
    // The template drops the wait after approval; the tenant had lengthened it and retitled S2.
    const theirs = withStep(BASE, S2, { approved: undefined });
    theirs.steps = theirs.steps.filter((s) => s.id !== S3);
    const mine = withStep(withStep(BASE, S3, { hours: 12 }), S2, {
      title: { en: 'Approve {record} now' },
    });
    const { plan, item, live, units } = upgrade(mine, theirs);
    expect(plan.issues).toEqual([]);
    expect(units).toEqual([
      [`/steps/${S2}`, 'both', 'tenant'],
      [`/steps/${S3}`, 'gone', 'tenant'],
    ]);
    const gone = item?.units?.find((u) => u.unit === `/steps/${S3}`);
    expect(gone).toEqual({
      unit: `/steps/${S3}`,
      status: 'gone',
      take: 'tenant',
      base: stepOf(BASE, S3),
      tenant: stepOf(mine, S3),
    });
    // Kept: the tenant's step is added again after the steps that are there.
    expect(live.steps.map((s) => s.id)).toEqual([S1, S2, S4, S3]);
    expect(stepOf(live, S3)).toEqual(stepOf(mine, S3));
    expect(stepOf(live, S2)).toEqual(stepOf(mine, S2));
    expect(treeIssues(live)).toEqual([]);

    // Dropped, and S2 given up: the template's workflow.
    const dropped = upgrade(mine, theirs, {
      [`/steps/${S3}`]: 'drop',
      [`/steps/${S2}`]: 'template',
    });
    expect(dropped.units).toEqual([
      [`/steps/${S2}`, 'both', 'template'],
      [`/steps/${S3}`, 'gone', 'drop'],
    ]);
    expect(canon(dropped.live)).toBe(canon(theirs));
    expect(dropped.plan.issues).toEqual([]);
    // `drop` is for gone units only, `template` not for them.
    expect(() => upgrade(mine, theirs, { [`/steps/${S2}`]: 'drop' })).toThrow();
    expect(() => upgrade(mine, theirs, { [`/steps/${S3}`]: 'template' })).toThrow();
  });

  it('`start` is a unit of its own: the tenant’s new first step and the template’s step change both hold', () => {
    const first = step('3922', { type: 'wait', hours: 1, next: S1 });
    const mine = { ...copy(BASE), start: first.id, steps: [...copy(BASE).steps, first] };
    const theirs = withStep(BASE, S1, { title: { en: '{actor} opened {record}' } });
    const { plan, live, units } = upgrade(mine, theirs);
    expect(plan.issues).toEqual([]);
    expect(units).toEqual([
      ['/start', 'tenant', 'tenant'],
      [`/steps/${first.id}`, 'tenant', 'tenant'],
    ]);
    expect(live.start).toBe(first.id);
    expect(stepOf(live, S1)).toEqual(stepOf(theirs, S1));
    expect(treeIssues(live)).toEqual([]);
  });
});

describe('generated workflows: an upgrade of a tenant edit and a template edit stays a valid tree', () => {
  it('the base, both edits and the merged body are valid workflows', () => {
    const rng = new Rng(0x7c50_3003);
    let merged = 0;
    for (let i = 0; merged < 200 && i < 2000; i++) {
      const base = deepFreeze(genBody('workflow', rng)) as Workflow;
      const mine = deepFreeze(edit('workflow', base, rng)) as Workflow;
      const patch = diffBody('workflow', body(base), body(mine));
      if (!patch) continue;
      const theirs = deepFreeze(edit('workflow', base, rng, 3, focusOf(patch))) as Workflow;
      const rebased = rebasePatch('workflow', body(base), body(theirs), patch);
      const out = applyPatch('workflow', body(theirs), rebased.patch);
      const where = { i, base, mine, theirs, patch, rebased };
      expect(
        [treeIssues(base), treeIssues(mine), treeIssues(theirs)],
        JSON.stringify(where),
      ).toEqual([[], [], []]);
      expect(out.skipped).toEqual([]);
      expect(treeIssues(out.body), JSON.stringify({ ...where, out })).toEqual([]);
      merged += 1;
    }
    expect(merged).toBe(200);
  });
});
