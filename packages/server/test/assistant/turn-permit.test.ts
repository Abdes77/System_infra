// The permit of a turn (TAS1S07): what is asked of the model and when, that it is asked once a turn
// whatever dies, what the reader is given, and what is kept. Which sentences may save is
// `permit.test.ts`; the hostile ones are `permit-hostile.test.ts`.
import type { ResolvedRecordType } from '@erp/config';
import { ForbiddenError, ValidationError } from '@erp/db';
import type { Values } from '@erp/records';
import { MockLanguageModelV4 } from 'ai/test';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  invoiceDoc,
  invoiceSchema,
  withServicePlace,
} from '../../../records/test/documents/support.ts';
import {
  type AskModelInput,
  modelHooks,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { collectGrounds } from '../../src/ai/grounds.ts';
import { showParts } from '../../src/ai/shown.ts';
import {
  type NameResult,
  namesIn,
  type PermitAnswer,
  type PermitSchema,
  readPermit,
} from '../../src/assistant/permit.ts';
import { callClock } from '../../src/assistant/turns/budget.ts';
import { runCall } from '../../src/assistant/turns/call.ts';
import { permitOf, permitRequestOf, permitSchemaOf } from '../../src/assistant/turns/permit.ts';
import { cancelTurn, readTurn, TurnLostError } from '../../src/assistant/turns/store.ts';
import { registerAssistantTools, type ToolRun } from '../../src/assistant/turns/tools.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { UsageCounters } from '../../src/usage.ts';
import { invoiceWorkspace } from '../finance/invoice-template.ts';
import { crmWorkspace } from '../procedures/support.ts';
import {
  create,
  fieldId,
  forget,
  type Message,
  type PermitWorld,
  permitCall,
  permitFor,
  permitWorld,
  storedPermit,
  turnOf,
  typeId,
  update,
  type Who,
  whole,
} from './permit-support.ts';
import { contextOf } from './support.ts';
import { caller, changeRow, leasedTurn, toolRun, trailOf } from './turns-support.ts';

/** The schemas that the two halves of the reader were given, in the order of the calls. */
const reader = vi.hoisted(() => ({ named: [] as unknown[], read: [] as unknown[] }));
vi.mock('../../src/assistant/permit.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/assistant/permit.ts')>();
  return {
    ...real,
    namesIn: (...args: Parameters<typeof real.namesIn>) => {
      reader.named.push(args[1].schema);
      return real.namesIn(...args);
    },
    readPermit: (...args: Parameters<typeof real.readPermit>) => {
      reader.read.push(args[1].schema);
      return real.readPermit(...args);
    },
  };
});

// Several tests wait for another call, on a busy machine too.
vi.setConfig({ testTimeout: 30_000 });
const WAIT = { timeout: 15_000 };

type Change = PermitAnswer['changes'][number];

let world: PermitWorld;
/** What the stand-in was asked. */
let asked: AskModelInput[] = [];
/** A tool that needs the permit, as the ones that save will. */
let probe: (ctx: TenantContext, run: ToolRun) => unknown;
registerAssistantTools({
  name: 'x_permit_probe',
  description: 'Asks for the permit of the turn.',
  input: z.object({}),
  kind: 'read',
  execute: async (ctx, _, run) => {
    await probe(ctx, run);
    return { output: {}, outcome: 'read', grounds: [] };
  },
});

beforeAll(async () => {
  world = await permitWorld();
}, 120_000);
beforeEach(() => {
  for (const name of ['ANTHROPIC_API_KEY', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL'])
    vi.stubEnv(name, '');
  asked = [];
  reader.named = [];
  reader.read = [];
  setModelTurnListenerForTests((input) => asked.push(input));
});
afterEach(async () => {
  setMockFixtures([]);
  setModelTurnListenerForTests(null);
  modelHooks.languageModel = null;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const { user } of Object.values(world.as)) await forget(user);
});
afterAll(() => {
  setMockFixtures([]);
});

/** The stand-in answers every request with these changes. */
const says = (...changes: Change[]) =>
  setMockFixtures([{ match: '', steps: [{ object: { changes } }] }]);
const userText = () =>
  asked.map(({ messages }) => String((messages[0] as { content: string }).content));
const LOST = 'Set deal Acme stage to Lost';
const ACME = update('Acme', { Stage: 'Lost' }, 'deal');
const NONE = { state: 'none' };
const acmeLost = () => ({
  permit: {
    source: 'words',
    changes: [
      {
        kind: 'update',
        typeId: typeId('deal'),
        recordId: world.id('deal Acme'),
        values: [{ fieldId: fieldId('deal.Stage'), value: 'lost' }],
        used: false,
      },
    ],
  },
  names: [
    { of: typeId('deal'), name: 'Acme', id: world.id('deal Acme') },
    { of: `option:${fieldId('deal.Stage')}`, name: 'Lost', id: 'lost' },
  ],
});

// ---------- the ranges ----------

describe('what was typed', () => {
  /** The message of these parts; a part in brackets was pasted. */
  const parts = (...texts: (string | [string])[]): Message => {
    let at = 0;
    const typed = texts.flatMap((part) => {
      const from = at;
      at += typeof part === 'string' ? part.length : part[0].length;
      return typeof part === 'string' ? [{ from, to: at }] : [];
    });
    return { text: texts.flat().join(''), typed };
  };
  const house = 'create project "Roof \u{1f3e0}"';
  const pair = house.indexOf('\u{1f3e0}') + 1;
  const end = LOST.length;

  it.each<[string, Message, Change?]>([
    [
      'a pasted end of the name',
      parts('Set Acme', [' Holding AB'], ' stage to Lost'),
      update('Acme Holding AB', { Stage: 'Lost' }),
    ],
    [
      'the same, and the model names the typed part',
      parts('Set Acme', [' Holding AB'], ' stage to Lost'),
    ],
    ['"-Old" glued on', parts('Set deal Acme', ['-Old'], ' stage to Lost')],
    ['"Never " in front', parts(['Never '], 'set deal Acme stage to Lost')],
    ['one pasted space', parts('Set deal Acme', [' '], 'stage to Lost')],
    ['a pasted space at the end', parts(LOST, [' '])],
    ['a line pasted below', parts(LOST, ['\nset deal Bosch stage to Won'])],
    ['no ranges', { text: LOST, typed: null }],
    ['an empty list', { text: LOST, typed: [] }],
    [
      'ranges that overlap',
      {
        text: LOST,
        typed: [
          { from: 0, to: 10 },
          { from: 8, to: end },
        ],
      },
    ],
    ['a range given twice', { text: LOST, typed: [...whole(LOST), ...whole(LOST)] }],
    ['a range that is reversed', { text: LOST, typed: [{ from: end, to: 0 }] }],
    [
      'ranges out of order',
      {
        text: LOST,
        typed: [
          { from: 9, to: end },
          { from: 0, to: 9 },
        ],
      },
    ],
    ['a range past the end', { text: LOST, typed: [{ from: 0, to: end + 1 }] }],
    [
      'half a surrogate pair',
      { text: house, typed: [{ from: 0, to: pair }] },
      create('project', { Name: 'Roof \u{1f3e0}' }),
    ],
    ['two typed lines', { text: `${LOST}\nplease` }],
    ['nothing but spaces', { text: '   ' }],
  ])('%s: no permit and no request', async (_, message, answer = ACME) => {
    says(answer);
    const { permit, stored } = await permitFor(world.as.seller, message);
    expect([permit, stored, asked.length]).toEqual([null, null, 0]);
  });

  it('ranges that touch are one, also inside a pair, and so is a line end behind the sentence', async () => {
    says(ACME);
    const touching = {
      text: LOST,
      typed: [
        { from: 0, to: 9 },
        { from: 9, to: end },
      ],
    };
    expect((await permitFor(world.as.seller, touching)).permit).toEqual(acmeLost());
    expect((await permitFor(world.as.seller, { text: `${LOST}\n` })).permit).toEqual(acmeLost());
    says(create('project', { Name: 'Roof \u{1f3e0}' }));
    const typed = [
      { from: 0, to: pair },
      { from: pair, to: house.length },
    ];
    expect((await permitFor(world.as.seller, { text: house, typed })).permit).toMatchObject({
      permit: { changes: [{ kind: 'create', typeId: typeId('project') }] },
      names: [],
    });
  });

  it('1,000 characters are read and 1,001 are not', async () => {
    const note = (length: number) => {
      const [before, after] = ['Set deal Acme note to "', '"'];
      const piece = 'x'.repeat(length - before.length - after.length);
      says(update('Acme', { Note: piece }, 'deal'));
      return permitFor(world.as.seller, { text: before + piece + after });
    };
    expect((await note(1000)).permit?.permit.changes).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(await note(1001)).toMatchObject({ permit: null, stored: null });
    expect(asked).toHaveLength(1);
  });
});

// ---------- what the user may do ----------

describe('the types and fields of the user', () => {
  beforeAll(async () => {
    // In a workspace where a contact has the name of a deal.
    await world.add('contact', 'Acme');
  });
  const permits = async (who: Who, text: string, answer: Change) => {
    says(answer);
    const { permit, stored } = await permitFor(world.as[who], { text });
    if (!permit) expect(stored).toEqual(NONE);
    return permit?.permit.changes[0];
  };

  it('"set contact Acme stage to Lost" needs a contact that may be written', async () => {
    const text = 'set contact Acme stage to Lost';
    const answer = update('Acme', { Stage: 'Lost' }, 'contact');
    expect(await permits('all', text, answer)).toMatchObject({ typeId: typeId('contact') });
    for (const who of ['reader', 'seller'] as const) {
      expect(await permits(who, text, answer), who).toBeUndefined();
      expect(await permits(who, text, ACME), who).toBeUndefined();
      expect(await permits(who, text, update('Acme', { Stage: 'Lost' })), who).toBeUndefined();
    }
    expect(asked).toHaveLength(7);
  });

  it('"set Acme stage to Lost" is the deal unless the user can read a contact of that name', async () => {
    const text = 'set Acme stage to Lost';
    const answer = update('Acme', { Stage: 'Lost' });
    expect(await permits('seller', text, answer)).toMatchObject({
      typeId: typeId('deal'),
      recordId: world.id('deal Acme'),
    });
    expect(await permits('reader', text, answer)).toBeUndefined();
    expect(await permits('all', text, answer)).toBeUndefined();
  });

  it('a type that is hidden leaves no trace: as with a word that is no type', async () => {
    const out: unknown[] = [];
    for (const name of ['log', 'info', 'warn', 'error'] as const)
      vi.spyOn(console, name).mockImplementation((...args) => void out.push([name, ...args]));
    const { ctx, user } = world.as.seller;
    // Two words of one length: the figures are the same too.
    const seen = [];
    for (const word of ['contact', 'gadgets']) {
      out.length = 0;
      says(update('Acme', { Stage: 'Lost' }, word));
      const usage = new UsageCounters();
      const held = await leasedTurn(user, turnOf({ text: `set ${word} Acme stage to Lost` }));
      const run = toolRun(held);
      const permit = await permitOf({ ...ctx, usage }, run.held, run);
      const answer = (await caller(ctx, run)('propose_update', {
        typeId: typeId('deal'),
        id: world.id('deal Acme'),
        expectedVersion: 1,
        values: { [fieldId('deal.Stage')]: 'won' },
      })) as Record<string, unknown>;
      const row = await readTurn(user.db, user.userId, held.row.id);
      const { proposalId, ...said } = answer;
      const shown = await showParts(ctx, [[{ kind: 'proposal', proposalId: String(proposalId) }]]);
      seen.push({
        permit,
        said,
        stored: row?.permit,
        tokens: row?.tokens,
        card: (shown[0]?.[0] as { card?: object } | undefined)?.card,
        usage: usage.items(user.tenantId, new Date(0)),
        out: [...out],
        audit: (await trailOf(user, held.row.id)).audit.map(({ action }) => action),
      });
    }
    expect(seen[0]).toMatchObject({ permit: null, stored: NONE, said: { proposed: true } });
    expect(JSON.stringify((seen[0] as { card?: object }).card)).toContain('Acme');
    expect(seen[1]).toEqual(seen[0]);
    // Its name is in no request, but for the message itself.
    const [first = ''] = userText();
    const names = first.slice(0, first.lastIndexOf('set contact'));
    expect(names).toContain('"Deal"');
    expect(names).not.toMatch(/contact|kontakt|جهة/i);
  });

  it('a field to read only that can be meant is asked, a hidden one changes nothing', async () => {
    // "High" is an option of the priority and of the risk.
    const text = 'set deal Acme to High';
    const answer = update('Acme', { Priority: 'High' }, 'deal');
    expect(await permits('seller', text, answer)).toMatchObject({
      values: [{ fieldId: fieldId('deal.Priority'), value: 'high' }],
    });
    expect(await permits('reader', text, answer)).toBeUndefined();
    const named = 'set deal Acme risk to High';
    const risk = update('Acme', { Risk: 'High' }, 'deal');
    expect(await permits('all', named, risk)).toMatchObject({
      values: [{ fieldId: fieldId('deal.Risk'), value: 'high' }],
    });
    expect(await permits('reader', named, risk)).toBeUndefined();
    expect(await permits('seller', named, risk)).toBeUndefined();
  });

  it('gives the reader the names in every language, the label, and what may be written', () => {
    const typeIn = (who: Who, key: string) =>
      permitSchemaOf(world.as[who].ctx).types.find(({ id }) => id === typeId(key));
    // The languages come in the order of the database.
    const contact = typeIn('reader', 'contact');
    expect(contact?.names.toSorted()).toEqual(['Contact', 'Contacts', 'Kontakt', 'جهة']);
    expect(contact).toMatchObject({
      create: false,
      update: false,
      label: fieldId('contact.Name'),
      fields: [{ names: ['Name'], type: 'text' }, { id: fieldId('contact.Stage') }],
    });
    const stage = contact?.fields[1];
    expect(stage?.names.toSorted()).toEqual(['Fas', 'Phase', 'Stage', 'المرحلة']);
    expect(stage?.options).toEqual([
      { id: 'won', names: ['Won'] },
      { id: 'lost', names: ['Lost'] },
    ]);
    expect(typeIn('seller', 'contact')).toBeUndefined();
    const deal = typeIn('reader', 'deal');
    expect(deal).toMatchObject({ create: true, update: true });
    const locked = deal?.fields.filter((f) => f.readOnly).map(({ names }) => names[0]);
    expect(locked).toEqual(['Risk', 'Number', 'Score']);
    expect(deal?.fields.find(({ names }) => names[0] === 'Company')).toMatchObject({
      targetTypeId: typeId('company'),
    });
    expect(typeIn('seller', 'deal')?.fields.map(({ names }) => names[0])).not.toContain('Risk');
    // Made anew for each request.
    const { ctx } = world.as.seller;
    expect(permitSchemaOf(ctx)).not.toBe(permitSchemaOf(ctx));
  });
});

// ---------- what the store fills ----------

/** The fields of a type that the store judges when they are sent; it leaves out the others. */
async function judged(write: (values: Values) => Promise<unknown>, type: ResolvedRecordType) {
  // No field can hold this, so each one that is not dropped is refused by its id.
  const values = Object.fromEntries(type.fields.map(({ id }) => [id, { no: 'value' }]));
  const error = await write(values as never).then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (error instanceof ForbiddenError) return null;
  if (error !== null && !(error instanceof ValidationError)) throw error;
  const paths = (error?.issues ?? []).filter(({ code }) => code !== 'required').map((i) => i.path);
  return type.fields.filter(({ id }) => paths.some((path) => path.split('.')[0] === id));
}

describe('a field the store fills itself', () => {
  let crm: TenantContext;
  let finance: TenantContext;
  beforeAll(async () => {
    const w = await crmWorkspace();
    crm = await contextOf(w.members.admin.session, w.host);
    const all = { allow: true };
    const types = invoiceDoc({}, withServicePlace(invoiceSchema()))
      .filter(({ kind }: { kind: string }) => kind === 'record_type')
      .map(({ id }: { id: string }) => id);
    const rules = Object.fromEntries(
      types.map((id) => [id, { read: all, create: all, update: all, delete: all }]),
    );
    const i = await invoiceWorkspace({ roles: { clerk: { rules } } });
    finance = await contextOf(i.members.clerk.session, i.host);
  }, 120_000);

  it('is one to read only, over every field of the CRM and of the invoices', async () => {
    let [kept, filled] = [0, 0];
    for (const ctx of [crm, finance]) {
      const schema = permitSchemaOf(ctx);
      for (const type of ctx.config.recordTypes) {
        const own = schema.types.find(({ id }) => id === type.id);
        const writable = own?.fields.filter((f) => !f.readOnly).map(({ id }) => id);
        const taken = await judged((values) => ctx.store.create(type.id, { values }), type);
        // A type whose rows only the system makes takes nothing at all.
        if (!taken) continue;
        expect(taken.map(({ id }) => id).sort(), type.key).toEqual(writable?.sort());
        kept += taken.length;
        filled += type.fields.length - taken.length;
      }
    }
    expect(kept).toBeGreaterThan(40);
    expect(filled).toBeGreaterThan(5);
  });

  it('is dropped from an update as from a create', async () => {
    const { ctx } = world.as.all;
    const id = await world.add('deal', 'Filled');
    const type = ctx.config.recordTypes.find((t) => t.id === typeId('deal')) as ResolvedRecordType;
    const row = await ctx.store.get(type.id, id);
    const taken = await judged(
      (values) => ctx.store.update(type.id, id, { expectedVersion: row?.version ?? 0, values }),
      type,
    );
    const writable = permitSchemaOf(ctx)
      .types.find((t) => t.id === type.id)
      ?.fields.filter((f) => !f.readOnly);
    expect(taken?.map((f) => f.id)).toEqual(writable?.map((f) => f.id));
    expect(writable).toHaveLength(type.fields.length - 2);
  });

  it('is asked when an order names it', () => {
    const VALUES: Partial<Record<string, string>> = {
      number: '5',
      money: '5 EUR',
      date: '2027-03-04',
      text: '"X"',
      longText: '"X"',
    };
    let orders = 0;
    for (const ctx of [crm, finance]) {
      const schema = permitSchemaOf(ctx);
      for (const type of schema.types.filter((t) => t.update)) {
        for (const field of type.fields.filter((f) => f.readOnly)) {
          const value = VALUES[field.type] ?? field.options?.[0]?.names[0];
          if (value === undefined) continue;
          const text = `Set this ${type.names[0]?.toLowerCase()}'s ${field.names[0]} to ${value}`;
          const place = { typeId: type.id, recordId: world.id('deal Acme') };
          const values = [{ field: field.id, piece: value.replaceAll('"', '') }];
          const change = {
            kind: 'update',
            type: type.names[0]?.toLowerCase(),
            record: 'this',
            values,
          };
          const read = (of: PermitSchema) => {
            const words = { typed: [text], place, schema: of };
            const answer = { changes: [change] };
            const names = new Map(
              namesIn(answer, words).map(({ of, name }): [string, NameResult] => [
                `${of}:${name.toLowerCase()}`,
                { kind: 'none' },
              ]),
            );
            return readPermit(answer, { ...words, names });
          };
          expect(read(schema), text).toBeNull();
          // It is the mark alone that stops it.
          const free = structuredClone(schema);
          for (const each of free.types.flatMap((t) => t.fields)) delete each.readOnly;
          if (read(free)) orders += 1;
        }
      }
    }
    expect(orders).toBeGreaterThan(3);
  });
});

// ---------- the request ----------

/** The provider answers with `reply`; the requests as they were sent. */
function provider(reply: (n: number, signal: AbortSignal) => Response | Promise<Response>) {
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'model-under-test');
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', (_url: unknown, init: { body: string; signal: AbortSignal }) => {
    sent.push(JSON.parse(init.body));
    return Promise.resolve(reply(sent.length, init.signal));
  });
  return sent;
}
const message = (text: string, stop = 'end_turn') =>
  new Response(
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'model-under-test',
      content: [{ type: 'text', text }],
      stop_reason: stop,
      stop_sequence: null,
      usage: { input_tokens: 300, output_tokens: 40 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
const answered = (...changes: Change[]) => message(JSON.stringify({ changes }));

describe('the request', () => {
  it('holds the message and the names of what the user may write, and nothing else', async () => {
    const sent = provider(() => answered(update('this', { Stage: 'Lost' })));
    const { ctx, user } = world.as.reader;
    // An earlier message, a file and a call of this turn, and the open record: none of them goes.
    await leasedTurn(user, { text: 'MARKER-EARLIER' });
    const held = await leasedTurn(user, {
      ...turnOf({
        text: 'set this deal to Lost',
        place: { typeId: typeId('deal'), recordId: world.id('deal Bosch') },
      }),
      calls: [{ name: 'list_records', input: { q: 'MARKER-CALL' }, outcome: 'read' }],
    });
    await permitOf(ctx, held, permitCall());
    expect(sent).toHaveLength(1);
    const body = JSON.stringify(sent[0]);
    expect(sent[0]).toMatchObject({ model: 'model-under-test', max_tokens: 600 });
    // No tool of ours: at most the one by which the SDK asks an unknown model for the form.
    expect((sent[0] as { tools: { name: string }[] }).tools.map(({ name }) => name)).toEqual([
      'json',
    ]);
    expect(sent[0]?.messages).toHaveLength(1);
    expect(body).toContain('set this deal to Lost');
    expect(body).toContain('A record is open: yes');
    for (const name of ['Deal', 'Affär', 'صفقة', 'Projects', 'Stage', 'Wahrscheinlichkeit'])
      expect(body, name).toContain(name);
    // Contacts and the risk may only be read; the store fills the number and the score.
    for (const name of ['Contact', 'Kontakt', 'Risk', 'Number', 'Score', 'MARKER', 'Bosch'])
      expect(body, name).not.toContain(name);
    for (const id of [held.row.id, world.id('deal Bosch'), typeId('deal'), fieldId('deal.Stage')])
      expect(body).not.toContain(id);
    // A hidden field is not there either, nor a pasted part: that message is not sent at all.
    await permitFor(world.as.seller, { text: LOST });
    expect(JSON.stringify(sent[1])).not.toMatch(/Risk|Contact/);
    expect(JSON.stringify(sent[1])).toContain('A record is open: no');
    const pasted = `${LOST} MARKER-PASTED`;
    await permitFor(world.as.seller, { text: pasted, typed: whole(LOST) });
    expect(sent).toHaveLength(2);
  });

  it('says which field a new record is called by, where one may be made', () => {
    const { user } = permitRequestOf(LOST, permitSchemaOf(world.as.seller.ctx), false);
    const lines = user.split('\n').filter((line) => line.startsWith('{'));
    const types = lines.map((line) => JSON.parse(line));
    expect(types.find(({ type }) => type.includes('Project'))).toEqual({
      type: expect.arrayContaining(['Project', 'Projekt', 'مشروع', 'Projects']),
      fields: [['Name']],
      calledBy: ['Name'],
    });
    const schema = permitSchemaOf(world.as.seller.ctx);
    for (const type of schema.types) type.create = false;
    expect(permitRequestOf(LOST, schema, false).user).not.toContain('calledBy');
    expect(user.endsWith(`\n${LOST}`)).toBe(true);
  });

  it('counts for the workspace and for the limits of the turn', async () => {
    provider(() => answered(ACME));
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    const usage = new UsageCounters();
    expect(await permitOf({ ...ctx, usage }, held, permitCall())).toEqual(acmeLost());
    const row = await readTurn(user.db, user.userId, held.row.id);
    expect(row).toMatchObject({ tokens: 340, steps: 0, toolCalls: 0, saves: 0 });
    expect(row?.costMicroUsd).toBeGreaterThan(0);
    const counted = usage
      .items(user.tenantId, new Date())
      .map(({ metric, value }) => [metric, value]);
    expect(counted).toContainEqual(['ai_tokens.assistant.permit', 340]);
    expect((await trailOf(user, held.row.id)).audit.map(({ action }) => action)).toEqual([
      'assistant.turn_start',
      'assistant.turn_permit',
      'assistant.turn_permit',
    ]);
    expect(JSON.stringify(await trailOf(user, held.row.id))).not.toMatch(/Acme|Lost/);
  });

  it('one the provider refuses for what it is is reported, without its text; a busy one is not', async () => {
    const reports: string[] = [];
    let status = 400;
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-under-test');
    vi.stubEnv('SENTRY_DSN', 'https://k@report.invalid/1');
    vi.stubGlobal('fetch', async (url: unknown, { body }: { body: string }) => {
      if (!String(url).includes('report.invalid'))
        return new Response('{"error":{"message":"SECRET-1"}}', { status });
      reports.push(body);
      return new Response('{}');
    });
    expect((await permitFor(world.as.seller, { text: LOST })).stored).toEqual(NONE);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('assistant: the call failed');
    expect(reports[0]).not.toMatch(/SECRET-1|Acme|Lost/);
    status = 429;
    expect((await permitFor(world.as.seller, { text: LOST })).stored).toEqual(NONE);
    expect(reports).toHaveLength(1);
  });

  it.each<[string, () => Response | Promise<Response>, number]>([
    ['a 429', () => new Response('{}', { status: 429 }), 0],
    ['a 400', () => new Response('{}', { status: 400 }), 0],
    ['no connection', () => Promise.reject(new TypeError('fetch failed')), 0],
    ['an answer that is cut', () => message('{"changes":[{"kind":"upd', 'max_tokens'), 340],
    [
      'a whole answer that ends at the limit',
      () => message(JSON.stringify({ changes: [ACME] }), 'max_tokens'),
      340,
    ],
    ['an answer of another form', () => message('{"changes":"all"}'), 340],
    ['words', () => message('Set it to Lost.'), 340],
    ['two changes', () => answered(ACME, ACME), 340],
  ])('%s: one request, no permit and no error', async (_, reply, tokens) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const sent = provider(reply);
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    expect(await permitOf(ctx, held, permitCall())).toBeNull();
    expect(await storedPermit(user, held.row.id)).toEqual(NONE);
    expect((await readTurn(user.db, user.userId, held.row.id))?.tokens).toBe(tokens);
    // Nor is it asked again, by this call or by the next.
    expect(await permitOf(ctx, held, permitCall())).toBeNull();
    expect(await permitOf(ctx, { ...held, lease: { ...held.lease } }, permitCall())).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('one that hangs is over after 5 seconds, and the step goes on and is not slow', async () => {
    const sent = provider(
      (_, signal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    let took = 0;
    probe = async (ctx, run) => {
      const from = performance.now();
      expect(await permitOf(ctx, run.held, run)).toBeNull();
      took = performance.now() - from;
    };
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    let steps = 0;
    const usage = {
      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 5, text: 5, reasoning: 0 },
    };
    modelHooks.languageModel = new MockLanguageModelV4({
      doGenerate: async () => {
        steps += 1;
        return steps === 1
          ? {
              content: [
                { type: 'tool-call', toolCallId: 'c1', toolName: 'x_permit_probe', input: '{}' },
              ],
              finishReason: { unified: 'tool-calls', raw: 'tool_use' },
              usage,
              warnings: [],
            }
          : {
              content: [{ type: 'text', text: 'Please confirm.' }],
              finishReason: { unified: 'stop', raw: 'end_turn' },
              usage,
              warnings: [],
            };
      },
    });
    const counters = new UsageCounters();
    const outcome = await runCall(
      { ...ctx, usage: counters },
      {
        ...held,
        messages: [{ role: 'user', content: LOST }],
        grounds: collectGrounds(),
        startedAt: Date.now(),
      },
      permitCall().deps,
    );
    expect(outcome).toMatchObject({
      kind: 'answer',
      text: 'Please confirm.',
      last: { cutSteps: 0 },
    });
    expect(took).toBeGreaterThan(4_900);
    // Far from what a step has: the rest of it was not lost.
    expect(took).toBeLessThan(15_000);
    expect(sent).toHaveLength(1);
    const row = await readTurn(user.db, user.userId, held.row.id);
    expect(row).toMatchObject({ permit: NONE, cutSteps: 0, state: 'working' });
    // What it cost nobody said: by estimate for the turn, and counted as one without figures.
    expect(row?.tokens).toBeGreaterThan(200);
    const unmetered = counters
      .items(user.tenantId, new Date())
      .find(({ metric }) => metric === 'ai_turns_unmetered');
    expect(unmetered?.value).toBe(1);
  });
});

describe('no request', () => {
  const none = async (over: Partial<Parameters<typeof permitOf>[2]>, change?: string) => {
    says(ACME);
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    if (change) await changeRow(user, held.row.id, change);
    const row = (await readTurn(user.db, user.userId, held.row.id)) ?? held.row;
    expect(await permitOf(ctx, { ...held, row }, permitCall(over))).toBeNull();
    expect(asked).toHaveLength(0);
    return storedPermit(user, held.row.id);
  };
  const text = async () => '';

  it.each([
    { mode: 'off', featuresOn: true },
    { mode: 'read_only', featuresOn: true },
    { mode: 'ask_always', featuresOn: true },
    { mode: 'on', featuresOn: false },
  ] as const)('when switched off just before: %o', async (state) => {
    expect(await none({ deps: { state: async () => state, text } })).toEqual(NONE);
  });

  it('for a turn 10 minutes old, and with less than 3 seconds left of the call', async () => {
    expect(await none({}, `created_at = now() - interval '10 minutes'`)).toBeNull();
    const late = callClock(0, () => 22_001);
    expect(await none({ clock: late })).toBeNull();
    // One second before both.
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    await changeRow(user, held.row.id, `created_at = now() - interval '9 minutes 50 seconds'`);
    const row = (await readTurn(user.db, user.userId, held.row.id)) ?? held.row;
    const clock = callClock(0, () => 21_000);
    expect(await permitOf(ctx, { ...held, row }, permitCall({ clock }))).toEqual(acmeLost());
    // A stored one is worth no more than a new one.
    const old = { ...row, createdAt: new Date(Date.now() - 600_000).toISOString() };
    expect(await permitOf(ctx, { ...held, row: old }, permitCall())).toBeNull();
  });

  it('when the turn has used up its tokens or its cost', async () => {
    expect(await none({}, 'tokens = 199990')).toEqual(NONE);
    expect(await none({}, 'cost_micro_usd = 500000')).toEqual(NONE);
  });

  it('when the run has ended', async () => {
    expect(await none({ signal: AbortSignal.abort() })).toEqual(NONE);
  });
});

// ---------- once a turn ----------

describe('once a turn', () => {
  const never = () => new Promise<never>(() => {});
  /** The next call of the turn: another process, so it shares nothing but the row. */
  const again = <T extends { lease: object }>(held: T): T => ({
    ...held,
    lease: { ...held.lease },
  });

  it('two tools of one step share the request, one schema, one reading and the permit', async () => {
    says(ACME);
    const { ctx, user } = world.as.seller;
    const run = toolRun(await leasedTurn(user, turnOf({ text: LOST })));
    const got: unknown[] = [];
    probe = async (ctx, run) => got.push(await permitOf(ctx, run.held, run));
    const call = caller(ctx, run);
    await Promise.all([call('x_permit_probe'), call('x_permit_probe')]);
    expect(run.ended).toBeNull();
    expect(got[0]).toEqual(acmeLost());
    expect(got[1]).toBe(got[0]);
    expect([asked.length, reader.named.length, reader.read.length]).toEqual([1, 1, 1]);
    expect(reader.named[0]).toBe(reader.read[0]);
  });

  it('a stored permit is given back as it is, also when it was used, and is not read again', async () => {
    says(ACME);
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    const first = await permitOf(ctx, held, permitCall());
    expect(await storedPermit(user, held.row.id)).toEqual({ state: 'given', ...acmeLost() });
    says(update('Acme', { Stage: 'Won' }, 'deal'));
    expect(await permitOf(ctx, again(held), permitCall())).toEqual(first);
    await changeRow(
      user,
      held.row.id,
      `permit = jsonb_set(permit, '{permit,changes,0,used}', 'true')`,
    );
    const used = await permitOf(ctx, again(held), permitCall());
    expect(used?.permit.changes[0]?.used).toBe(true);
    expect([asked.length, reader.read.length]).toEqual([1, 1]);
  });

  it.each(['before the request', 'while it runs', 'after the answer'] as const)(
    'killed %s: no second request, and a second answer is not used',
    async (at) => {
      const { ctx, user } = world.as.seller;
      const { deps } = permitCall();
      const call = new AbortController();
      const stuck = (signal: AbortSignal) =>
        new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
        });
      const sent = provider((n, signal) => {
        if (n > 1) return answered(update('Acme', { Stage: 'Won' }, 'deal'));
        return at === 'while it runs' ? stuck(signal) : answered(ACME);
      });
      const lookup = at === 'after the answer' ? { list: never } : {};
      const state = at === 'before the request' ? () => stuck(call.signal) : deps.state;
      const held = await leasedTurn(user, turnOf({ text: LOST }));
      // Nobody takes what it gives: the process of this call is gone.
      const first = permitOf(
        { ...ctx, store: { ...ctx.store, ...lookup } },
        held,
        permitCall({ deps: { ...deps, state }, signal: call.signal }),
      ).catch(() => {});
      const requests = at === 'before the request' ? 0 : 1;
      await vi.waitFor(async () => {
        expect(await storedPermit(user, held.row.id)).toEqual({ state: 'asked' });
        expect(sent).toHaveLength(requests);
      }, WAIT);
      expect(await permitOf(ctx, again(held), permitCall())).toBeNull();
      expect(sent).toHaveLength(requests);
      expect(await storedPermit(user, held.row.id)).toEqual({ state: 'asked' });
      call.abort();
      await first;
    },
  );

  it('a lookup of names that outlives the call gives none', async () => {
    says(ACME);
    const { ctx, user } = world.as.seller;
    const list: typeof ctx.store.list = () => never();
    const slow = { ...ctx, store: { ...ctx.store, list } };
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    // 3.2 seconds are left when it begins.
    const from = performance.now();
    const clock = callClock(0, () => 21_800 + Math.round(performance.now() - from));
    expect(await permitOf(slow, held, permitCall({ clock }))).toBeNull();
    expect(await storedPermit(user, held.row.id)).toEqual(NONE);
    // And so does the end of the run.
    const controller = new AbortController();
    const other = await leasedTurn(user, turnOf({ text: LOST }));
    const ended = permitOf(slow, other, permitCall({ signal: controller.signal }));
    await vi.waitFor(() => expect(asked).toHaveLength(2), WAIT);
    controller.abort();
    expect(await ended).toBeNull();
  });

  it('a turn that is cancelled meanwhile is lost, and keeps no permit', async () => {
    const { ctx, user } = world.as.seller;
    const held = await leasedTurn(user, turnOf({ text: LOST }));
    provider(async () => {
      await cancelTurn(user.db, user.actor, held.row.id);
      return answered(ACME);
    });
    await expect(permitOf(ctx, held, permitCall())).rejects.toThrow(TurnLostError);
    expect(await storedPermit(user, held.row.id)).toBeNull();
    // Without the lease nothing is asked.
    const lost = await leasedTurn(user, turnOf({ text: LOST }));
    await changeRow(user, lost.row.id, 'lease_id = gen_random_uuid()');
    await expect(permitOf(ctx, lost, permitCall())).rejects.toThrow(TurnLostError);
    expect(await storedPermit(user, lost.row.id)).toBeNull();
  });
});

// ---------- the names ----------

describe('the names behind a permit', () => {
  const namesFor = async (text: string, answer: Change, open?: string) => {
    says(answer);
    const place = open
      ? { typeId: typeId(open.split(' ')[0] ?? ''), recordId: world.id(open) }
      : {};
    const { permit } = await permitFor(world.as.seller, { text, place });
    if (!permit) throw new Error(`no permit: ${text}`);
    return permit.names;
  };
  const link = (name: string) => ({
    of: typeId(name.split(' ')[0] ?? ''),
    name: name.slice(name.indexOf(' ') + 1),
    id: world.id(name),
  });

  it('are the record, a linked record, a person, and an option; none for "this" and a new one', async () => {
    const parent = await namesFor(
      'Set company Nordic parent to "Volvo"',
      update('Nordic', { Parent: 'Volvo' }, 'company'),
    );
    expect(parent).toEqual([link('company Nordic'), link('company Volvo')]);
    const owner = await namesFor(
      'Set deal Acme owner to Anna Berg',
      update('Acme', { Owner: 'Anna Berg' }, 'deal'),
    );
    const anna = { of: 'person', name: 'Anna Berg', id: world.id('person Anna Berg') };
    expect(owner).toEqual([link('deal Acme'), anna]);
    // As it was typed, and as it was looked up.
    const sv = await namesFor(
      'sätt affär ACME till lost',
      update('ACME', { Fas: 'lost' }, 'affär'),
    );
    expect(sv).toEqual([
      { ...link('deal Acme'), name: 'ACME' },
      { of: `option:${fieldId('deal.Stage')}`, name: 'lost', id: 'lost' },
    ]);
    const amount = update('this', { Amount: '5 EUR' }, 'deal');
    expect(await namesFor("set this deal's amount to 5 EUR", amount, 'deal Acme')).toEqual([]);
    // Its own name as a value is a name all the same.
    const itself = update('this', { Parent: 'Nordic' }, 'company');
    expect(await namesFor("set this company's parent to Nordic", itself, 'company Bosch')).toEqual([
      link('company Nordic'),
    ]);
    expect(await namesFor('create project "Attic"', create('project', { Name: 'Attic' }))).toEqual(
      [],
    );
  });

  it('a record that is called "This" has its name, and the open one has none', async () => {
    await world.add('deal', 'This');
    const answer = update('This', { Stage: 'Lost' }, 'deal');
    const [first] = await namesFor('Set deal "This" stage to Lost', answer, 'deal Acme');
    expect(first).toEqual(link('deal This'));
    const open = await namesFor(
      'Set this deal to Lost',
      update('this', { Stage: 'Lost' }, 'deal'),
      'deal This',
    );
    expect(open.map(({ of }) => of)).toEqual([`option:${fieldId('deal.Stage')}`]);
  });

  it('a deal of a longer name stops an order without quotation marks (F-94)', async () => {
    await world.add('deal', 'Norrvik');
    await world.add('deal', 'Norrvik Syd');
    says(update('Norrvik', { Stage: 'Lost' }, 'deal'));
    const { permit } = await permitFor(world.as.seller, { text: 'Set deal Norrvik stage to Lost' });
    expect(permit).toBeNull();
    const quoted = await namesFor(
      'Set deal "Norrvik" stage to Lost',
      update('Norrvik', { Stage: 'Lost' }, 'deal'),
    );
    expect(quoted[0]).toEqual(link('deal Norrvik'));
  });
});
