// A lead whose stored status is no option of the bound field any more (a publish took the option away;
// TINB4S09 review): the store refuses to carry that status with an assessment, and the write that goes
// without it must not pass over a lead that is won, lost or merged meanwhile.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createRecordStore,
  type RecordRow,
  type SchemaView,
  type TypePolicy,
  type ValuesPatch,
} from '@erp/records';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { bindLeads, type LeadBinding } from '../../../src/inbox/leads/binding.ts';
import { LeadAssessment } from '../../../src/inbox/leads/contract.ts';
import { writeAssessment, writeHooks } from '../../../src/inbox/leads/write.ts';
import { inboxRecords } from '../../../src/inbox/records.ts';
import { type InboxTenant, inboxTenant } from '../support.ts';

const system: Actor = { userId: null, staffId: null, requestId: 'inbox-stale-status' };
const all: TypePolicy = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
  hidden: [],
};
/** The option the publish takes away. */
const GONE = 'contacted';

let t: InboxTenant;
let lead: LeadBinding;
/** The tenant's types with the option, and as the publish leaves them. */
let before: SchemaView;
let after: SchemaView;

beforeAll(async () => {
  t = await inboxTenant('instale');
  const map = JSON.parse(readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'));
  lead = await bindLeads(t.db, system, t.schema, map);
  after = t.schema;
  before = structuredClone(t.schema);
  const status = before.types
    .find((type) => type.id === lead.typeId)
    ?.fields.find((field) => field.id === lead.statusFieldId);
  if (!status?.options) throw new Error('no status options');
  status.options.push({ id: GONE });
}, 60_000);

afterEach(() => {
  writeHooks.afterStep = null;
});

const member = (schema: SchemaView) =>
  createRecordStore({
    db: t.db,
    schema,
    policy: { types: {}, all },
    actor: { userId: newId(), staffId: null, requestId: 'inbox-stale-member' },
  });

/** A lead a member gave the status that is no option any more. */
async function staleLead(): Promise<string> {
  const values = { [lead.fields.name as string]: 'Vera', [lead.statusFieldId]: GONE };
  return (await member(before).create(lead.typeId, { values: values as ValuesPatch })).id;
}

const read = async (id: string): Promise<RecordRow> =>
  (await member(after).get(lead.typeId, id)) as RecordRow;

async function setStatus(id: string, status: string): Promise<void> {
  const expectedVersion = (await read(id)).version;
  const values = { [lead.statusFieldId]: status } as ValuesPatch;
  await member(after).update(lead.typeId, id, { expectedVersion, values });
}

const assess = async (id: string) =>
  writeAssessment(
    t.db,
    await inboxRecords(t.tenantId, { schemaOf: async () => after }),
    lead,
    id,
    LeadAssessment.parse({
      facts: [],
      score: 80,
      qualified: true,
      status: 'qualified',
      reasons: ['Everything needed is known.'],
      missing: [],
      disqualifyCode: null,
      area: null,
    }),
    { contactFacts: true, actor: system, schemaOf: async () => after },
  );

describe('a lead whose status is no option any more', () => {
  it('is assessed, and keeps the status', async () => {
    const id = await staleLead();
    expect(await assess(id)).toMatchObject({ state: 'written' });
    const { values } = await read(id);
    expect(values[lead.fields.score]).toBe(80);
    expect(values[lead.statusFieldId]).toBe(GONE);
  });

  it.each(['won', 'lost', 'merged'])(
    'is not written once it is %s, at any step',
    async (status) => {
      for (const step of ['read', 'stored'] as const) {
        // Before the first write, and before a second one that leaves out what the store refused.
        for (const nth of [1, 2]) {
          const id = await staleLead();
          let seen = 0;
          writeHooks.afterStep = async (now, leadId) => {
            if (leadId === id && now === step && ++seen === nth) await setStatus(id, status);
          };
          const done = await assess(id);
          const { values } = await read(id);
          // One write was enough: nobody closed the lead before it.
          if (nth === 2 && seen === 1) {
            expect([done.state, values[lead.statusFieldId]]).toEqual(['written', GONE]);
            continue;
          }
          expect([step, nth, done.state, values[lead.fields.score]]).toEqual([
            step,
            nth,
            'closed',
            undefined,
          ]);
          expect(values[lead.statusFieldId]).toBe(status);
        }
      }
    },
  );
});
