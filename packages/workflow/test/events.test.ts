// The list of events a workflow may wait for (part 41, Q41.2001, Q41.2002): every topic and name
// once, every name one the formula language reads, every input a text, and nothing taken from the
// prototype of an object. The list is written here a second time on purpose: a topic or an input
// that leaves it breaks published workflows.
import { describe, expect, it } from 'vitest';
import { parseFormula } from '../../formula/src/parse/index.ts';
import { scopeAt, treeIssues, WORKFLOW_EVENTS, WORKFLOW_LIMITS } from '../src/index.ts';

const STEP = '00000000-0000-4000-8000-000000000001';
const ROLE = '00000000-0000-4000-8000-000000000002';
const body = (trigger: Record<string, unknown>) => ({
  name: { en: 'Event' },
  enabled: true,
  trigger: { kind: 'event', ...trigger },
  runAs: { kind: 'role', roleId: ROLE },
  start: STEP,
  steps: [{ id: STEP, type: 'wait', hours: 1 }],
});

describe('WORKFLOW_EVENTS', () => {
  it('holds these topics with these inputs (name: member)', () => {
    expect(
      Object.fromEntries(
        WORKFLOW_EVENTS.map((e) => [
          e.topic,
          Object.fromEntries(e.inputs.map((i) => [i.name, i.member])),
        ]),
      ),
    ).toEqual({
      'advertising.started': { only: 'only' },
      'advertising.stopped': { level: 'level', cause: 'cause' },
      'advertising.change.applied': {
        account_id: 'accountId',
        change_id: 'changeId',
        kind: 'kind',
      },
      'advertising.limit.near': { account_id: 'accountId' },
      'advertising.funds.received': { charge_id: 'chargeId', purpose: 'purpose' },
      'advertising.funds.failed': { charge_id: 'chargeId', code: 'code' },
      'advertising.lead.received': {
        receipt_id: 'receiptId',
        account_id: 'accountId',
        platform: 'platform',
        type_id: 'typeId',
        record_id: 'recordId',
      },
    });
    expect(new Set(WORKFLOW_EVENTS.map((e) => e.feature))).toEqual(
      new Set(['advertising.workflows']),
    );
  });

  it('holds each topic once, and each name and member of a topic once', () => {
    const topics = WORKFLOW_EVENTS.map((e) => e.topic);
    expect(new Set(topics).size).toBe(topics.length);
    for (const { topic, inputs } of WORKFLOW_EVENTS) {
      expect(inputs.length, topic).toBeGreaterThan(0);
      expect(new Set(inputs.map((i) => i.name)).size, topic).toBe(inputs.length);
      expect(new Set(inputs.map((i) => i.member)).size, topic).toBe(inputs.length);
    }
  });

  it('names every input in lower case with `_`, as the formula language reads it, a text', () => {
    for (const { topic, inputs } of WORKFLOW_EVENTS) {
      for (const { name } of inputs) {
        expect(name, topic).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
        expect(parseFormula(`input.${name}`).ok, `${topic} ${name}`).toBe(true);
      }
      expect(scopeAt(body({ topic }), STEP), topic).toEqual([
        {
          name: 'input',
          kind: 'inputs',
          inputs: inputs.map((i) => ({ name: i.name, type: 'text' })),
        },
      ]);
    }
    // Why a name is not the member: the language has no upper-case letter in a name.
    expect(parseFormula('input.accountId').ok).toBe(false);
  });
});

describe('the shape reads the list', () => {
  it('takes every topic, with each of its names in `where`', () => {
    for (const { topic, inputs } of WORKFLOW_EVENTS) {
      expect(treeIssues(body({ topic })), topic).toEqual([]);
      const where = Object.fromEntries(
        inputs.slice(0, WORKFLOW_LIMITS.eventWhereNames).map((i) => [i.name, ['a']]),
      );
      expect(treeIssues(body({ topic, where })), topic).toEqual([]);
    }
  });

  it('refuses the names every object has, as a topic and as an input', () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    expect(names).toContain('constructor');
    expect(names).toContain('__proto__');
    for (const name of names) {
      expect(treeIssues(body({ topic: name })), name).toEqual([
        { path: 'trigger.topic', code: 'invalid_shape' },
      ]);
      // An own member of this name, as `JSON.parse` makes it.
      const where: unknown = JSON.parse(`{ "${name}": ["a"] }`);
      expect(treeIssues(body({ topic: 'advertising.started', where })), name).toEqual([
        { path: `trigger.where.${name}`, code: 'invalid_shape' },
      ]);
    }
  });
});
