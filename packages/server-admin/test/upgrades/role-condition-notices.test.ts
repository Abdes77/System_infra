// `roleConditionNotices` (TUI04S01e, configuration.md §10.7): after a template upgrade or a rollback,
// where does a workflow's service role pick its records by a value it cannot see itself? Its own
// condition names a field that is hidden from it in the schema after the write (a computed,
// numbered or default-fed field that came to read a hidden one, at any depth), and did not before. Such a write goes
// through: `workflowUpgradeIssues` refuses nothing here, whoever wrote the workflow and the role.
// TUI04S01f: the same for an API key and an outgoing webhook that acts as the role.
import type { ConfigStack } from '@erp/config';
import type { ActingAsRole } from '@erp/server';
import { describe, expect, it } from 'vitest';
import {
  changedRoleConditions,
  roleConditionNotices,
  workflowUpgradeIssues,
} from '../../src/config/index.ts';

const id = (n: number): string => `0190f901-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const TICKET = id(10);
const CRATE = id(11);
const SUBJECT = id(20);
const SECRET = id(21);
const TOTAL = id(22);
const SUM = id(23);
const BOX = id(24);
const NUMBER = id(25);
const DAY = id(26);
const DUE = id(27);
const CODE = id(28);
const SVC = id(30);
const WF = id(40);
const WF2 = id(41);
const STEP = id(50);

type Obj = Record<string, unknown>;
const all = { allow: true };
const object = (objectId: string, kind: string, key: string, body: Obj): Obj => ({
  id: objectId,
  kind,
  key,
  rev: 1,
  body,
});
const type = (objectId: string, key: string): Obj =>
  object(objectId, 'record_type', key, {
    name: { en: key },
    pluralName: { en: `${key}s` },
    storage: 'json',
  });
const field = (objectId: string, key: string, more: Obj = {}, typeId = TICKET): Obj =>
  object(objectId, 'field', key, { typeId, type: 'text', name: { en: key }, order: 1, ...more });
const total = (formula: string): Obj => field(TOTAL, 'total', { computed: { formula } });
const sum = (formula: string): Obj => field(SUM, 'sum', { computed: { formula } });

const is = (fieldId: string, value = 'x') => ({
  v: 1,
  root: { op: 'eq', left: { field: fieldId }, right: { value } },
});
/** The service role: reads the crates, and the tickets as `rules` says, never the secret. */
const role = (rules: Obj, fields: Obj = { [SECRET]: 'hidden' }): Obj =>
  object(SVC, 'role', 'svc', {
    name: { en: 'Service' },
    grants: {},
    rules: { [TICKET]: { ...rules, fields }, [CRATE]: { read: all } },
  });
const picks = (fieldId: string) => ({ allow: true, when: is(fieldId) });
/** Reads the tickets whose total is "x". */
const byTotal = role({ read: picks(TOTAL) });

const body = (more: Obj = {}): Obj => ({
  name: { en: 'Notify' },
  enabled: true,
  trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
  runAs: { kind: 'role', roleId: SVC },
  start: STEP,
  steps: [{ id: STEP, type: 'notify', to: { roles: [SVC] }, title: { en: 'New' } }],
  ...more,
});
const flow = (more: Obj = {}, objectId = WF): Obj =>
  object(objectId, 'workflow', `x_w${objectId.slice(-2)}`, body(more));

const SCHEMA = [
  type(TICKET, 'ticket'),
  type(CRATE, 'crate'),
  field(SUBJECT, 'subject'),
  field(SECRET, 'secret'),
  field(BOX, 'box', { type: 'reference', targetTypeId: CRATE }),
  field(DAY, 'day', { type: 'date' }),
  field(DUE, 'due', { type: 'date' }),
  field(CODE, 'code', {}, CRATE),
];
const stack = (layer: Obj[], tenant: Obj[] = []): ConfigStack =>
  ({
    layers: [
      {
        templateId: TEMPLATE,
        version: 1,
        doc: { schemaVersion: 2, objects: [...SCHEMA, ...layer] },
      },
    ],
    doc: { schemaVersion: 2, objects: tenant },
  }) as unknown as ConfigStack;
/** The notices of a write that nothing refuses. */
const told = (before: ConfigStack, after: ConfigStack) => {
  const input = { before, after, activeLimit: 50 };
  expect(workflowUpgradeIssues(input)).toEqual([]);
  return roleConditionNotices(input);
};
const notice = (fieldId: string, more: Obj = {}) => ({
  code: 'role_condition_hidden',
  workflowId: WF,
  roleId: SVC,
  typeId: TICKET,
  action: 'read',
  fieldId,
  reaches: [{ typeId: TICKET, fieldId: SECRET }],
  ...more,
});

describe('roleConditionNotices: what an upgrade says and does not refuse (TUI04S01e)', () => {
  it('the role keeps its condition and the version makes its computed field read what is hidden from the role', () => {
    // Whoever holds the workflow and the role: the tenant, or staff alone.
    for (const [layer, tenant] of [
      [[byTotal], [flow()]],
      [[byTotal, flow()], []],
      [[], [byTotal, flow()]],
    ] as [Obj[], Obj[]][]) {
      expect(
        told(
          stack([...layer, total('subject')], tenant),
          stack([...layer, total('secret')], tenant),
        ),
      ).toEqual([notice(TOTAL)]);
    }
  });

  it('the same when the write changes the workflow too', () => {
    const renamed = flow({ name: { en: 'Notify us' } });
    expect(
      told(
        stack([byTotal, total('subject'), flow()], []),
        stack([byTotal, total('secret'), renamed], []),
      ),
    ).toEqual([notice(TOTAL)]);
    expect(
      told(
        stack([byTotal, total('subject')], [flow()]),
        stack([byTotal, total('secret')], [renamed]),
      ),
    ).toEqual([notice(TOTAL)]);
  });

  it('through two computed fields in a chain', () => {
    expect(
      told(
        stack([byTotal, total('sum'), sum('subject')], [flow()]),
        stack([byTotal, total('sum'), sum('secret')], [flow()]),
      ),
    ).toEqual([notice(TOTAL)]);
  });

  it('a number pattern that is now dated by a hidden field, and a reference into a type the role cannot read', () => {
    const numbered = (dateFieldId: string) =>
      field(NUMBER, 'number', {
        autoNumber: { pattern: '{YYYY}-{0000}', dateFieldId },
      });
    const byNumber = role({ read: picks(NUMBER) }, { [DUE]: 'hidden' });
    expect(
      told(stack([byNumber, numbered(DAY)], [flow()]), stack([byNumber, numbered(DUE)], [flow()])),
    ).toEqual([notice(NUMBER, { reaches: [{ typeId: TICKET, fieldId: DUE }] })]);

    const noCrates = object(SVC, 'role', 'svc', {
      name: { en: 'Service' },
      grants: {},
      rules: { [TICKET]: { read: picks(TOTAL) } },
    });
    expect(
      told(
        stack([noCrates, total('subject')], [flow()]),
        stack([noCrates, total('box.code')], [flow()]),
      ),
    ).toEqual([notice(TOTAL, { reaches: [{ typeId: CRATE, fieldId: CODE }] })]);
  });

  it('a field that now starts with a copy of a hidden one, and a computed field over it', () => {
    const plain = field(SUM, 'sum');
    const copied = field(SUM, 'sum', { defaultValue: { formula: 'secret' } });
    const bySum = role({ read: picks(SUM) });
    expect(told(stack([bySum, plain], [flow()]), stack([bySum, copied], [flow()]))).toEqual([
      notice(SUM),
    ]);
    expect(
      told(
        stack([byTotal, plain, total('sum')], [flow()]),
        stack([byTotal, copied, total('sum')], [flow()]),
      ),
    ).toEqual([notice(TOTAL)]);
  });

  it('staff’s workflow and role alone: the tenant made the field read a hidden one, and the version gives the role a condition on it', () => {
    const reading = role({ read: all });
    const ours = { ...total('secret'), rev: 2, base: { layer: TEMPLATE, rev: 1 } };
    const v1 = [reading, total('subject'), flow()];
    const v2 = [byTotal, total('subject'), flow()];
    expect(told(stack(v1, [ours]), stack(v2, [ours]))).toEqual([notice(TOTAL)]);
    // Without his entry the field reads what the role sees.
    expect(told(stack(v1), stack(v2))).toEqual([]);
    // The hidden field itself is told as it is.
    expect(told(stack(v1), stack([role({ read: picks(SECRET) }), v1[1] as Obj, flow()]))).toEqual([
      notice(SECRET),
    ]);
  });

  it('the condition of a branch, and the link a branch goes through', () => {
    const linked = role({ read: { ...picks(TOTAL), via: [{ field: BOX }] } });
    expect(
      told(stack([linked, total('subject')], [flow()]), stack([linked, total('secret')], [flow()])),
    ).toEqual([notice(TOTAL)]);
    const through = (fields: Obj) => role({ read: { allow: true, via: [{ field: BOX }] } }, fields);
    expect(
      told(stack([through({}), flow()]), stack([through({ [BOX]: 'hidden' }), flow()])),
    ).toEqual([notice(BOX, { reaches: [{ typeId: TICKET, fieldId: BOX }] })]);
  });

  it('each action and each workflow of the role, in their order', () => {
    const both = role({ delete: picks(TOTAL), update: picks(TOTAL), read: all });
    const flows = [flow(), flow({}, WF2)];
    expect(
      told(stack([both, total('subject')], flows), stack([both, total('secret')], flows)),
    ).toEqual(
      [WF, WF2].flatMap((workflowId) =>
        ['update', 'delete'].map((action) => notice(TOTAL, { workflowId, action })),
      ),
    );
  });

  describe('says nothing', () => {
    const moved = (svc: Obj, was: string, now: string, more: Obj = {}) =>
      told(stack([svc, total(was)], [flow(more)]), stack([svc, total(now)], [flow(more)]));

    it('when the field stays visible, or the role may read what it reads', () => {
      expect(moved(byTotal, 'subject', 'subject & "!"')).toEqual([]);
      expect(moved(role({ read: picks(TOTAL) }, {}), 'subject', 'secret')).toEqual([]);
      expect(
        moved(role({ read: picks(TOTAL) }, { [SECRET]: 'readonly' }), 'subject', 'secret'),
      ).toEqual([]);
    });

    it('when the condition reached the hidden field before too, or no longer does', () => {
      expect(moved(byTotal, 'secret', 'secret & "!"')).toEqual([]);
      expect(moved(byTotal, 'secret', 'subject')).toEqual([]);
    });

    it('for a workflow that is switched off, one that runs as the triggering user, and one the write removes', () => {
      expect(moved(byTotal, 'subject', 'secret', { enabled: false })).toEqual([]);
      expect(moved(byTotal, 'subject', 'secret', { runAs: { kind: 'trigger' } })).toEqual([]);
      expect(
        told(stack([byTotal, total('subject'), flow()]), stack([byTotal, total('secret')])),
      ).toEqual([]);
    });

    it('for a change of the schema that does not touch the condition, and a role without one', () => {
      expect(
        told(
          stack([byTotal, total('subject'), sum('subject')], [flow()]),
          stack([byTotal, total('subject'), sum('secret')], [flow()]),
        ),
      ).toEqual([]);
      expect(moved(role({ read: all }), 'subject', 'secret')).toEqual([]);
    });
  });

  describe('for API keys and webhooks that act as the role (TUI04S01f)', () => {
    const KEY = id(60);
    const HOOK = id(61);
    const key: ActingAsRole = { kind: 'api_key', id: KEY, name: 'Shop sync', roleId: SVC };
    const hook: ActingAsRole = { kind: 'webhook', id: HOOK, name: 'Stock', roleId: SVC };
    const of = ({ kind, id: actingId, name }: ActingAsRole, more: Obj = {}) => {
      const { workflowId: _, ...rest } = notice(TOTAL, more);
      return { ...rest, acting: { kind, id: actingId, name } };
    };
    const written = (was: string, now: string, svc: Obj = byTotal, flows = [flow()]) => ({
      before: stack([svc, total(was)], flows),
      after: stack([svc, total(now)], flows),
      activeLimit: 50,
    });

    it('a workflow, a key and a webhook of one role: one notice each and action, the workflow’s as it was', () => {
      const both = role({ read: picks(TOTAL), delete: picks(TOTAL) });
      const input = written('subject', 'secret', both);
      const actions = ['read', 'delete'];
      const ofFlow = actions.map((action) => notice(TOTAL, { action }));
      expect(roleConditionNotices(input, [])).toEqual(ofFlow);
      const told = roleConditionNotices(input, [], [key, hook]);
      expect(told).toEqual([
        ...ofFlow,
        ...actions.map((action) => of(key, { action })),
        ...actions.map((action) => of(hook, { action })),
      ]);
      // The entry of a workflow has the members and their order it had before.
      expect(JSON.stringify(told.slice(0, 2))).toBe(
        JSON.stringify(roleConditionNotices(input, [])),
      );
      expect(Object.keys(told[0] ?? {})[0]).toBe('workflowId');
    });

    it('without any workflow, and no refusal comes of it', () => {
      const input = written('subject', 'secret', byTotal, []);
      expect(workflowUpgradeIssues(input)).toEqual([]);
      expect(roleConditionNotices(input, [], [key])).toEqual([of(key)]);
      expect([...changedRoleConditions(input).keys()]).toEqual([SVC]);
    });

    it('says nothing for another role, and names no role to ask for when no condition changed its meaning', () => {
      const other = { ...key, roleId: id(31) };
      expect(roleConditionNotices(written('subject', 'secret'), [], [other])).toEqual([
        notice(TOTAL),
      ]);
      for (const [was, now, svc] of [
        ['subject', 'subject & "!"', byTotal],
        ['secret', 'secret & "!"', byTotal],
        ['secret', 'subject', byTotal],
        ['subject', 'secret', role({ read: all })],
        ['subject', 'secret', role({ read: picks(TOTAL) }, {})],
      ] as const) {
        const input = written(was, now, svc);
        expect(changedRoleConditions(input).size).toBe(0);
        expect(roleConditionNotices(input, [], [key, hook])).toEqual([]);
      }
    });
  });

  it('a condition the workflow is refused for is not told again; another of the same role is', () => {
    const before = stack([role({ read: all, update: picks(TOTAL) }), total('subject')], [flow()]);
    const after = stack(
      [role({ read: picks(TOTAL), update: picks(TOTAL) }), total('secret')],
      [flow()],
    );
    const input = { before, after, activeLimit: 50 };
    const issues = workflowUpgradeIssues(input);
    expect(issues).toEqual([
      {
        path: `objects.${WF}`,
        code: 'run_as_exceeds',
        message: JSON.stringify([
          { kind: 'hidden', typeId: TICKET, action: 'read', fieldId: TOTAL },
        ]),
      },
    ]);
    expect(roleConditionNotices(input)).toEqual([notice(TOTAL, { action: 'update' })]);
    expect(roleConditionNotices(input, issues)).toEqual([notice(TOTAL, { action: 'update' })]);
  });
});
