// What of the knowledge base the assistant gets (docs/HOWTO.md, "Read the knowledge base"): its
// answers go to a model, so the setting `ai.sends` decides what they hold, as `assistantReader`
// has it. At `off` no fact, no website and no profile; at `public`, the default, no internal fact;
// at `all` everything. The same call over HTTP, for a person's screen, holds everything always, and
// so does the card, which only the person sees.

import { getTenantDb } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardOf, runAction } from '../../src/assistant/index.ts';
import { callAsUser, contractProcedures } from '../../src/assistant/run.ts';
import { askTenant } from '../../src/knowledge/questions.ts';
import type { AiSends } from '../../src/knowledge/settings.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { KNOWLEDGE_FEATURES, seedFacts, setAiSends, unique } from '../knowledge/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { contextOf, overHttp } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const OPEN = unique('open');
const SECRET = unique('secret');
const COMPANY = unique('company');
const SITE = `https://${unique('site')}.example.test/`;
const FORBIDDEN = { ok: false, code: 'FORBIDDEN' };

const app = testApp();
let t: Workspace;
let session: TestSession;
let ctx: TenantContext;
let openId: string;
let secretId: string;

const run = (path: string, input?: unknown) =>
  runAction(ctx, path, input, 'confirmed', { mode: async () => 'on' });
const screen = (path: string, input?: unknown) => overHttp(app, session, t.host, path, input);
/** Which of the four marks an answer holds. */
const marks = (answer: unknown) => {
  const text = JSON.stringify(answer);
  return { open: text.includes(OPEN), secret: text.includes(SECRET) };
};
const EVERYTHING = { open: true, secret: true };

beforeAll(async () => {
  t = await crmWorkspace();
  await grantFeatures(t.tenantId, [...KNOWLEDGE_FEATURES, 'knowledge.profile']);
  const fact = { origin: 'manual', category: 'faq' } as const;
  [openId, secretId] = (await seedFacts(t, [
    { ...fact, id: 'open', title: `Gutters ${OPEN}`, content: `We clean gutters ${OPEN}.` },
    {
      ...fact,
      id: 'secret',
      title: `Gutters ${SECRET}`,
      content: `Our margin on gutters ${SECRET}.`,
      audience: 'internal',
    },
  ] as Parameters<typeof seedFacts>[1])) as [string, string];
  await withConn('migrator', 'tenant', async (c) => {
    await c.query(`select set_config('app.tenant_id', $1, false)`, [t.tenantId]);
    await c.query(
      `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host, status)
       values ($1::uuid, gen_random_uuid(), 'website', $2, $3, 'ready')`,
      [t.tenantId, SITE, new URL(SITE).host],
    );
  });
  session = t.members.admin.session;
  ctx = await contextOf(session, t.host);
  const named = { expectedVersion: null, fields: { names: [COMPANY] } };
  expect(await screen('knowledge.profile.update', named)).toMatchObject({ ok: true });
}, 120_000);
beforeEach(() => setAiSends(t, 'public'));

describe('a read of the knowledge base through the assistant', () => {
  const READS: [AiSends, { open: boolean; secret: boolean }][] = [
    ['public', { open: true, secret: false }],
    ['all', EVERYTHING],
  ];
  it.each(READS)('at %s holds what may leave', async (sends, given) => {
    await setAiSends(t, sends);
    for (const [path, input] of [
      ['knowledge.items.list', { includeArchived: true }],
      ['knowledge.search', { query: 'gutters' }],
    ] as const) {
      const mine = await run(path, input);
      expect(mine.ok, path).toBe(true);
      expect(marks(mine), path).toEqual(given);
      expect(marks(await screen(path, input)), path).toEqual(EVERYTHING);
    }
    expect(JSON.stringify(await run('knowledge.profile.get'))).toContain(COMPANY);
    expect(JSON.stringify(await run('knowledge.sources.list'))).toContain(SITE);
  });

  it('at off holds nothing, and the screen everything', async () => {
    await setAiSends(t, 'off');
    for (const path of [
      'knowledge.items.list',
      'knowledge.profile.get',
      'knowledge.sources.list',
    ]) {
      const input = path === 'knowledge.items.list' ? {} : undefined;
      expect(await run(path, input), path).toEqual(FORBIDDEN);
      expect((await screen(path, input)).ok, path).toBe(true);
    }
    const found = await run('knowledge.search', { query: 'gutters' });
    expect(found).toMatchObject({ ok: true, output: { facts: [] } });
    expect(marks(await screen('knowledge.search', { query: 'gutters' }))).toEqual(EVERYTHING);
  });

  // Its rule is `never`; the handler asks the setting all the same, should that change.
  it('of the pictures is not offered, and gives nothing at off', async () => {
    const path = 'knowledge.images.list';
    expect(await run(path)).toEqual({ ok: false, code: 'NOT_FOUND' });
    const meta = contractProcedures().get(path)?.meta;
    if (!meta) throw new Error(path);
    const given = () => callAsUser({ ...ctx, toModel: true }, path, meta, undefined);
    expect(await given()).toEqual({ images: [] });
    await setAiSends(t, 'off');
    await expect(given()).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await screen(path)).toMatchObject({ ok: true, output: { images: [] } });
  });

  it('is what the assistant asks for, never what the caller can set over HTTP', async () => {
    const res = await app
      .as(session, t.host)
      .call('knowledge.items.list', { includeArchived: true, toModel: false });
    expect(marks(res.data)).toEqual(EVERYTHING);
    expect(ctx.toModel).toBeUndefined();
  });
});

describe('a change of the knowledge base through the assistant', () => {
  const pin = async (id: string, pinned: boolean) => {
    const listed = await screen('knowledge.items.list', {});
    const { items } = (
      listed as unknown as { output: { items: { id: string; version: number }[] } }
    ).output;
    const version = items.find((item) => item.id === id)?.version;
    return run('knowledge.items.pin', { id, pinned, expectedVersion: version });
  };

  it('is made, and its answer holds no text that may not leave', async () => {
    const internal = await pin(secretId, true);
    expect(internal).toMatchObject({
      ok: true,
      output: { id: secretId, pinned: true, audience: 'internal', title: '', content: '' },
    });
    expect(marks(await pin(openId, true))).toEqual({ open: true, secret: false });
    await setAiSends(t, 'off');
    const off = await pin(openId, false);
    expect(off).toMatchObject({ ok: true, output: { id: openId, pinned: false } });
    expect(marks(off)).toEqual({ open: false, secret: false });
    await setAiSends(t, 'all');
    expect(marks(await pin(secretId, false))).toEqual({ open: false, secret: true });
  });

  it('of the profile answers no field at off', async () => {
    await setAiSends(t, 'off');
    const { output } = (await screen('knowledge.profile.get')) as unknown as {
      output: { version: number };
    };
    const change = { expectedVersion: output.version, fields: { phone: '+46 8 123 45 67' } };
    expect(await run('knowledge.profile.update', change)).toMatchObject({
      ok: true,
      output: { version: output.version + 1, fields: {} },
    });
    expect(JSON.stringify(await screen('knowledge.profile.get'))).toContain(COMPANY);
  });

  it('has a card with the name of the fact for the person who confirms, whatever may leave', async () => {
    await setAiSends(t, 'off');
    const card = await cardOf(ctx, 'knowledge.items.pin', {
      id: secretId,
      pinned: true,
      expectedVersion: 1,
    });
    expect(marks(card)).toEqual({ open: false, secret: true });
  });

  it('of a question names it on the card, and at off neither lists nor answers with a choice', async () => {
    const choices = [`Gutters ${OPEN}`];
    const [id] = await inChange(getTenantDb(t.tenantId), (tx) =>
      askTenant(tx, [{ key: 'fact.pricing', askedFor: 'site', choices }]),
    );
    const list = 'knowledge.questions.list';
    const say = (expectedVersion: number) => ({ id, expectedVersion, answer: 'From 100.' });
    expect(marks(await run(list)).open).toBe(true);
    await setAiSends(t, 'off');
    expect(await run(list)).toEqual(FORBIDDEN);
    expect(marks(await screen(list)).open).toBe(true);
    const card = await cardOf(ctx, 'knowledge.questions.answer', say(1));
    expect(JSON.stringify(card)).toContain('What do your services cost?');
    expect(await run('knowledge.questions.answer', say(1))).toMatchObject({
      ok: true,
      output: { id, state: 'answered', choices: [] },
    });
    await setAiSends(t, 'public');
    expect(await run('knowledge.questions.answer', say(2))).toMatchObject({
      output: { version: 3, choices },
    });
  });

  it('of the logo has no card: nothing tells a person which picture an id is', async () => {
    const change = (fields: object) => ({ expectedVersion: 1, fields });
    expect((await cardOf(ctx, 'knowledge.profile.update', change({ names: [COMPANY] }))).kind).toBe(
      'card',
    );
    for (const logoId of [secretId, 'x']) {
      const card = await cardOf(ctx, 'knowledge.profile.update', change({ logoId }));
      expect(card).toEqual({ kind: 'hidden' });
    }
  });
});
