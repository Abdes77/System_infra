// `ai/actions.ts` (T13BS02B): a proposed create or update is checked as the record store would
// check it and becomes a draft, or a tool error; nothing is written. One seeded workspace with a
// role of the test's own: a deal field it may not see (with a default that is not valid when the
// deal is named "boom"), a read-only one, and companies it may read but not update.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ModelToolCall } from '../../src/adapters/model.ts';
import {
  type ProposalDraft,
  proposalTools,
  proposeChecks,
  runProposalTool,
} from '../../src/ai/actions.ts';
import { clip } from '../../src/ai/clip.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { contextOf } from './actions-support.ts';

const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const EMAIL = objectOf('field', 'email', COMPANY).id;
const OPEN = (objectOf('field', 'stage', DEAL).body as unknown as { options: { id: string }[] })
  .options[0]?.id as string;

const SECRET = '0190f300-0000-7000-8000-000000002101';
const ROLE = '0190f300-0000-7000-8000-000000002102';

const secretField = {
  id: SECRET,
  kind: 'field',
  key: 'x_secret',
  rev: 1,
  body: {
    typeId: DEAL,
    type: 'text',
    name: { en: 'Secret code' },
    order: 100,
    defaultValue: { formula: `IF(name = "boom", "${'x'.repeat(501)}", "fine")` },
  },
} as ConfigObject;
const allow = { allow: true };
const role = {
  id: ROLE,
  kind: 'role',
  key: 'x_proposer',
  rev: 1,
  body: {
    name: { en: 'Proposer' },
    grants: {},
    rules: {
      [DEAL]: {
        read: allow,
        create: allow,
        update: allow,
        fields: { [SECRET]: 'hidden', [PROBABILITY]: 'readonly' },
      },
      [COMPANY]: { read: allow, create: allow, update: { allow: false } },
    },
  },
} as ConfigObject;

let ws: Workspace;
let ctx: TenantContext;
let admin: TenantContext;
beforeAll(async () => {
  ws = await crmWorkspace('standard', [secretField, role]);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'test.ai-actions' },
    ws.mover.userId,
    [ROLE],
  );
  ctx = await contextOf(ws, ws.mover);
  admin = await contextOf(ws, ws.members.admin);
});

let seq = 0;
const call = (name: string, input: unknown): ModelToolCall => ({
  id: `call-${++seq}`,
  name,
  input,
});
const run = (name: string, input: unknown, made: ProposalDraft[] = [], max = 3) =>
  runProposalTool(ctx, call(name, input), { made, max });
const create = (values: Record<string, unknown>, made: ProposalDraft[] = [], max = 3) =>
  run('propose_create', { typeId: DEAL, values }, made, max);
const output = (ran: Awaited<ReturnType<typeof run>>) =>
  ran.result.output as { error?: string; issues?: unknown; proposed?: boolean; note?: string };
const deal = (name: string, more: Record<string, unknown> = {}) => ({
  [NAME]: name,
  [STAGE]: OPEN,
  ...more,
});
const stored = (values: Record<string, unknown>) =>
  admin.store.create(DEAL, { values: deal('Stored', values) as never });
const update = (
  row: { id: string; version: number },
  values: Record<string, unknown>,
  expectedVersion = row.version,
) => run('propose_update', { typeId: DEAL, id: row.id, expectedVersion, values });

describe('the proposal tools', () => {
  it('say that nothing changes until the user confirms', () => {
    const tools = proposalTools();
    expect(Object.keys(tools)).toEqual(['propose_create', 'propose_update']);
    for (const tool of Object.values(tools)) {
      expect(tool.description).toContain('Nothing changes until the user confirms');
      expect(tool.description).toContain('minor units');
      expect(tool.description).toContain('option id');
    }
  });

  it('refuse an unknown tool and a bad input', async () => {
    expect(output(await run('propose_delete', {}))).toMatchObject({ error: 'unknown_tool' });
    const bad = await run('propose_update', { typeId: DEAL, values: {} });
    expect(bad.result.isError).toBe(true);
    expect(output(bad)).toMatchObject({ error: 'invalid_input' });
    expect(output(bad).issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'id' })]),
    );
  });

  it('give a draft with normalised values and the record id of a create; nothing is written', async () => {
    const before = await admin.store.list({ typeId: COMPANY });
    const ran = await run('propose_create', {
      typeId: COMPANY,
      values: { [COMPANY_NAME]: '  Acme  ', [EMAIL]: 'Info@Acme.TEST' },
    });
    expect(ran.draft?.action).toEqual({
      kind: 'create',
      typeId: COMPANY,
      recordId: expect.any(String),
      values: { [COMPANY_NAME]: 'Acme', [EMAIL]: 'info@acme.test' },
    });
    expect(output(ran)).toEqual({
      proposed: true,
      proposalId: ran.draft?.id,
      note: 'Nothing changes until the user confirms.',
    });
    expect(ran.draft?.commandId).not.toBe(ran.draft?.id);
    expect(ran.read).toEqual([]);
    expect((await admin.store.list({ typeId: COMPANY })).rows).toEqual(before.rows);
    // The record id stands: a create with it is what confirm will make.
    const action = ran.draft?.action;
    if (action?.kind !== 'create') throw new Error('no create');
    const row = await ctx.store.create(COMPANY, { id: action.recordId, values: action.values });
    expect(row.id).toBe(action.recordId);
  });

  it('check an update against the stored record and its version', async () => {
    const row = await stored({ [AMOUNT]: { amount: 100, currency: 'EUR' } });
    const ran = await update(row, { [NAME]: ' Renamed ' });
    expect(ran.draft?.action).toEqual({
      kind: 'update',
      typeId: DEAL,
      recordId: row.id,
      expectedVersion: row.version,
      values: { [NAME]: 'Renamed' },
    });
    expect(ran.read).toEqual([{ typeId: DEAL, id: row.id }]);
    expect((await ctx.store.get(DEAL, row.id))?.version).toBe(row.version);
    const stale = await update(row, { [NAME]: 'Again' }, row.version + 1);
    expect(output(stale)).toMatchObject({
      error: 'version_conflict',
      message: expect.stringContaining('read the record again'),
    });
    expect(stale.draft).toBeUndefined();
  });

  it('refuse what the user may not change and what does not exist', async () => {
    const company = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Other' } });
    const forbidden = await run('propose_update', {
      typeId: COMPANY,
      id: company.id,
      expectedVersion: company.version,
      values: { [COMPANY_NAME]: 'Changed' },
    });
    expect(output(forbidden)).toMatchObject({ error: 'forbidden' });
    const unknownType = await proposeChecks(ctx, { kind: 'create', typeId: newId(), values: {} });
    expect(unknownType).toMatchObject({ ok: false, output: { error: 'forbidden' } });
    expect(output(await update({ id: newId(), version: 1 }, { [NAME]: 'x' }))).toMatchObject({
      error: 'not_found',
    });
  });

  it('report invalid and read-only values', async () => {
    expect(output(await create({ [NAME]: 'No stage' }))).toMatchObject({
      error: 'invalid_values',
      issues: [{ path: STAGE, code: 'required' }],
    });
    expect(output(await create(deal('x', { [PROBABILITY]: 5 })))).toMatchObject({
      error: 'invalid_values',
      issues: [{ path: PROBABILITY, code: 'read_only_field' }],
    });
  });

  it('make a hidden field look like an unknown one and never name it', async () => {
    for (const name of ['calm', 'boom']) {
      const unknown = newId();
      const answerFor = async (key: string) =>
        JSON.stringify(output(await create(deal(name, { [key]: 'a' })))).replaceAll(key, 'KEY');
      const hidden = await answerFor(SECRET);
      expect(hidden).toBe(await answerFor(unknown));
      expect(hidden).toContain('unknown_field');
    }
    // The configured default of the hidden field is refused: an issue without its path or name.
    const boom = await create(deal('boom'));
    expect(output(boom)).toMatchObject({ error: 'invalid_values', issues: [{ code: 'invalid' }] });
    expect(JSON.stringify(boom.result)).not.toContain(SECRET);
    expect(JSON.stringify(boom.result)).not.toContain('Secret');
  });

  it('refuse a text that was cut, and pass a whole new long one', async () => {
    const long = Array.from({ length: 120 }, (_, at) => `word${at} `).join('');
    const row = await stored({ [DESCRIPTION]: long });
    const shown = clip(long) as string;
    for (const value of [shown, `${shown} and more`]) {
      expect(output(await update(row, { [DESCRIPTION]: value }))).toMatchObject({
        error: 'cut_value',
      });
    }
    const whole = await update(row, { [DESCRIPTION]: `${long}${long}` });
    expect(whole.draft?.action.values).toEqual({ [DESCRIPTION]: `${long}${long}` });
  });

  it('refuse a cut text whose cut falls on an emoji, as the model gets it', async () => {
    const long = `${'a'.repeat(499)}\u{1f600}${' tail'.repeat(20)}`;
    const row = await stored({ [DESCRIPTION]: long });
    // The way to the model is UTF-8, which has no half of a surrogate pair.
    const shown = Buffer.from(clip(long) as string, 'utf8').toString('utf8');
    expect(shown).toBe(`${'a'.repeat(499)}…`);
    expect(output(await update(row, { [DESCRIPTION]: shown }))).toMatchObject({
      error: 'cut_value',
    });
  });

  it('give one draft for the same call twice', async () => {
    const first = await create(deal('Twice'));
    const made = [first.draft as ProposalDraft];
    // The same change although the create fixes a new record id, and also with the slots used up.
    for (const max of [3, 1]) {
      const again = await create(deal('  Twice '), made, max);
      expect(again.result.isError).toBe(false);
      expect(again.draft).toBeUndefined();
      expect(output(again)).toMatchObject({ proposalId: first.draft?.id });
    }
    const row = await stored({});
    const one = await update(row, { [NAME]: 'Once' });
    const two = await run(
      'propose_update',
      { typeId: DEAL, id: row.id, expectedVersion: row.version, values: { [NAME]: 'Once' } },
      [one.draft as ProposalDraft],
    );
    expect(two.draft).toBeUndefined();
    expect(output(two)).toMatchObject({ proposalId: one.draft?.id });
  });

  it('refuse the call past the limit', async () => {
    for (const max of [3, 2]) {
      const made: ProposalDraft[] = [];
      for (let at = 0; at < max; at++) {
        made.push((await create(deal(`Deal ${at}`), made, max)).draft as ProposalDraft);
      }
      const over = await create(deal('One too many'), made, max);
      expect(over.draft).toBeUndefined();
      expect(over.result.isError).toBe(true);
      expect(output(over)).toMatchObject({ error: 'too_many_proposals' });
    }
  });
});
