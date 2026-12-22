// The draft operations of the workflows, apart from the screen (T08DS03).
import {
  applyOps,
  type ConfigDoc,
  type DraftOp,
  KEY_PATTERN,
  type LiveObject,
  type WorkflowBody,
} from '@erp/config';
import { treeIssues } from '@erp/workflow';
import { describe, expect, it, vi } from 'vitest';
import { type BuilderApi, type DraftState, tenantSource } from '../../src/source.ts';
import type { WorkflowObject } from '../../src/workflow-editor/list.ts';
import {
  workflowAddOps,
  workflowDuplicateOps,
  workflowKey,
  workflowRemoveOps,
  workflowTakenKeys,
  workflowUpdateOps,
} from '../../src/workflow-editor/ops.ts';

// Fixtures.
const S1 = '0190f300-0000-7000-8000-0000000000a1';
const S2 = '0190f300-0000-7000-8000-0000000000a2';
const S3 = '0190f300-0000-7000-8000-0000000000a3';

/** A button workflow with a condition and a step in each branch. */
function branchedBody(name = 'Approve order'): WorkflowBody {
  return {
    name: { en: name },
    enabled: true,
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: S1,
    steps: [
      // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
      { id: S1, type: 'condition', when: { formula: 'true' }, then: S2, else: S3 },
      { id: S2, type: 'wait', hours: 1 },
      { id: S3, type: 'wait', hours: 2 },
    ],
  };
}

function workflow(id: string, key: string, body: WorkflowBody): LiveObject {
  return { id, kind: 'workflow', key, rev: 1, body } as LiveObject;
}

/** Ids in UUID v7 form, counted from `start`. */
function counter(start = 0x100): () => string {
  let n = start;
  return () => `0190f300-0000-7000-8000-${(n++).toString(16).padStart(12, '0')}`;
}

const ID = '0190f300-0000-7000-8000-0000000000c1';
const EMPTY: ConfigDoc = { schemaVersion: 1, objects: [] };

function apply(doc: ConfigDoc, ops: DraftOp[]): ConfigDoc {
  return applyOps({ owner: 'tenant', layers: [], base: EMPTY, doc }, ops);
}

describe('workflow draft operations', () => {
  it('adds, updates and removes a live workflow', () => {
    const body = branchedBody();
    let doc = apply(EMPTY, workflowAddOps({ id: ID, body }, new Set()));
    expect(doc.objects).toMatchObject([{ id: ID, kind: 'workflow', key: 'x_approve_order', body }]);

    const changed: WorkflowBody = { ...body, enabled: false, name: { en: 'Approve' } };
    doc = apply(doc, workflowUpdateOps(ID, changed));
    expect(doc.objects).toMatchObject([
      { id: ID, kind: 'workflow', key: 'x_approve_order', body: changed },
    ]);

    doc = apply(doc, workflowRemoveOps(ID));
    expect(doc.objects.some((o) => o.id === ID && 'body' in o)).toBe(false);
  });

  it('duplicates a branched workflow with fresh step ids and a sound tree', () => {
    const source = workflow(ID, 'x_approve_order', branchedBody()) as WorkflowObject;
    const doc0 = apply(EMPTY, workflowAddOps({ id: ID, body: source.body }, new Set()));
    const taken = workflowTakenKeys(doc0.objects as LiveObject[]);
    const ops = workflowDuplicateOps(source, counter(), taken, undefined, {
      en: 'Approve order',
    });
    const doc = apply(doc0, ops);
    const copy = doc.objects.find((o) => o.id !== ID) as WorkflowObject;
    expect(copy.id).toBe('0190f300-0000-7000-8000-000000000100');
    expect(copy.key).not.toBe('x_approve_order');
    expect(KEY_PATTERN.test(copy.key)).toBe(true);
    expect(copy.body.enabled).toBe(false);
    expect(treeIssues(copy.body)).toEqual([]);
    const ids = copy.body.steps.map((s) => s.id);
    expect(ids).toHaveLength(3);
    for (const old of [S1, S2, S3]) expect(ids).not.toContain(old);
    expect(copy.body.start).toBe(ids[0]);
    const first = copy.body.steps[0] as { then?: string; else?: string };
    expect([first.then, first.else]).toEqual([ids[1], ids[2]]);
    // the source is unchanged
    expect(source.body.steps.map((s) => s.id)).toEqual([S1, S2, S3]);
  });

  it('sends the ops through tenantSource with the state rev', async () => {
    const draft = { open: true, baseVersion: 1, rev: 7, doc: EMPTY, issues: [] };
    const builder = {
      draftGet: vi.fn(async () => ({ draft, layers: [] })),
      draftApply: vi.fn(async () => ({ ...draft, rev: 8 })),
    };
    const source = tenantSource({ builder } as unknown as BuilderApi);
    const state: DraftState = await source.load();
    const ops = workflowAddOps({ id: ID, body: branchedBody() }, new Set());
    const next = await source.apply(state, ops);
    expect(builder.draftApply).toHaveBeenCalledWith({ expectedRev: 7, ops });
    expect(next.rev).toBe(8);
  });
});

describe('workflowKey', () => {
  const body = branchedBody('Approve order');

  it('does not reuse a key another workflow holds; a key of another kind is free', () => {
    const other = '0190f300-0000-7000-8000-0000000000c2';
    const objects: LiveObject[] = [
      workflow(other, 'x_approve_order', branchedBody()),
      {
        id: ID,
        kind: 'role',
        key: 'x_send',
        rev: 1,
        body: { name: { en: 'Send' }, grants: {}, rules: {} },
      },
    ] as LiveObject[];
    const taken = workflowTakenKeys(objects);
    expect(taken).toEqual(new Set(['x_approve_order']));
    const key = workflowKey(body, ID, taken);
    expect(key).not.toBe('x_approve_order');
    expect(key).toBe('x_approve_order_000c1');
    expect(workflowKey(branchedBody('Send'), ID, taken)).toBe('x_send');
  });

  it('gives x_workflow for an Arabic-only name, or its free variant', () => {
    const arabic: WorkflowBody = { ...body, name: { ar: 'موافقة الطلب' } };
    expect(workflowKey(arabic, ID, new Set())).toBe('x_workflow');
    const arabicEn: WorkflowBody = { ...body, name: { en: 'موافقة' } };
    expect(workflowKey(arabicEn, ID, new Set())).toBe('x_workflow');
    expect(workflowKey(arabic, ID, new Set(['x_workflow']))).toBe('x_workflow_000c1');
  });

  it('keeps a long name within the key pattern', () => {
    const long: WorkflowBody = {
      ...body,
      name: { en: 'Send the monthly summary of every open order to the sales team' },
    };
    const key = workflowKey(long, ID, new Set());
    expect(KEY_PATTERN.test(key)).toBe(true);
    const taken = workflowKey(long, ID, new Set([key]));
    expect(taken).not.toBe(key);
    expect(KEY_PATTERN.test(taken)).toBe(true);
  });

  it('falls back to the id when the prefix breaks the pattern', () => {
    expect(workflowKey(body, ID, new Set(), 'X_')).toBe('X_workflow_000000c1');
  });
});
