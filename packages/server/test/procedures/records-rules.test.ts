// Rules through the procedures (step T07DS07; docs/design/part-07.md 2.24, 4.7; records.md §6.8,
// §6.9): a save that breaks a rule of its record type is answered `VALIDATION` whose issue
// carries the rule's id (`issueSchema` keeps `ruleId`), and nothing else of the rule: the client
// shows the configuration's message by `ruleId`. The deal of the CRM template gets a rule through
// the tenant's own layer over the template's object.
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from './support.ts';

const RULE = '0190f300-0000-7000-8000-000000077001';
const OVER = '0190f300-0000-7000-8000-000000077002';

const template = readTemplate(join(templatesDir, 'crm')) as { id: string };
const deal = objectOf('record_type', 'deal');
/** The template's deal with two rules: at most 90 (at the probability), and no name "Nope". */
const dealWithRules = {
  ...deal,
  rev: deal.rev + 1,
  base: { layer: template.id, rev: deal.rev },
  body: {
    ...deal.body,
    rules: [
      {
        id: RULE,
        check: 'ISBLANK(probability) OR probability <= 90',
        message: { en: 'At most 90' },
        fieldId: PROBABILITY,
      },
      { id: OVER, check: 'name <> "Nope"', message: { en: 'Not that name' } },
    ],
  },
} as ConfigObject;

interface Failure {
  code: string;
  status: number;
  data?: { issues?: Record<string, unknown>[] };
}

const app = testApp();
let ws: Workspace;
const call = <T>(m: Member, path: string, input: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));

beforeAll(async () => {
  ws = await crmWorkspace('standard', [dealWithRules]);
});

describe('a rule of a record type, through records.create and records.update', () => {
  it('records.create answers VALIDATION whose issue has the rule id and nothing else', async () => {
    const DEAL = deal.id;
    const res = await call<Failure>(ws.members.admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Too likely', [STAGE]: 'lead', [PROBABILITY]: 95 },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data.code).toBe('VALIDATION');
    expect(res.data.data).toEqual({
      issues: [{ path: PROBABILITY, code: 'rule_failed', ruleId: RULE }],
    });
    expect(JSON.stringify(res.data)).not.toContain('At most 90');

    const both = await call<Failure>(ws.members.sales, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Nope', [STAGE]: 'lead', [PROBABILITY]: 99 },
    });
    expect(both.status, JSON.stringify(both.data)).toBe(422);
    expect(both.data.data).toEqual({
      issues: [
        { path: PROBABILITY, code: 'rule_failed', ruleId: RULE },
        { path: '', code: 'rule_failed', ruleId: OVER },
      ],
    });
    const list = await call<{ rows: unknown[] }>(ws.members.admin, 'records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'gt', left: { field: PROBABILITY }, right: { value: 90 } } },
    });
    expect(list.status).toBe(200);
    expect(list.data.rows).toEqual([]);
  });

  it('records.update answers the same on the merged row, and a save that holds passes', async () => {
    const DEAL = deal.id;
    const created = await call<{ id: string; version: number }>(
      ws.members.admin,
      'records.create',
      { typeId: DEAL, values: { [NAME]: 'Likely', [STAGE]: 'lead', [PROBABILITY]: 90 } },
    );
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const refused = await call<Failure>(ws.members.admin, 'records.update', {
      typeId: DEAL,
      id: created.data.id,
      expectedVersion: 1,
      values: { [PROBABILITY]: 91 },
    });
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    expect(refused.data.data).toEqual({
      issues: [{ path: PROBABILITY, code: 'rule_failed', ruleId: RULE }],
    });
    const renamed = await call<Failure>(ws.members.admin, 'records.update', {
      typeId: DEAL,
      id: created.data.id,
      expectedVersion: 1,
      values: { [NAME]: 'Nope' },
    });
    expect(renamed.data.data).toEqual({
      issues: [{ path: '', code: 'rule_failed', ruleId: OVER }],
    });
    const updated = await call<{ version: number }>(ws.members.admin, 'records.update', {
      typeId: DEAL,
      id: created.data.id,
      expectedVersion: 1,
      values: { [PROBABILITY]: 50 },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    expect(updated.data.version).toBe(2);
  });
});
