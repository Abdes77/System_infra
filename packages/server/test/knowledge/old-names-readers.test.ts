// What is new since the old names read through `readKnowledge` (Q45.506, TWS5S06): `coreFacts` and
// `retrieveKnowledge` read as a reply, `knowledge.search` as a person on a screen. So the feature
// `knowledge.core`, the setting `ai.sends` and the audience of a fact decide what the two functions
// give; the search gives members every fact; another tenant's facts never come back.
import { getTenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { coreFacts, retrieveKnowledge } from '../../src/knowledge/retrieve.ts';
import { AI_SENDS_VALUES, type AiSends } from '../../src/knowledge/settings.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { inChange, type KnowledgeTenant, knowledgeTenant, seedFacts, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const app = testApp();
const QUESTION = 'What are your hours?';

/** A pinned public fact and a pinned internal one, both found by `QUESTION`. */
const pair = (mark: string) =>
  (['public', 'internal'] as const).map((audience) => ({
    category: 'hours' as const,
    title: `${mark} ${audience} hours`,
    content: `Our hours, ${mark}, ${audience}.`,
    origin: 'manual' as const,
    pinned: true,
    audience,
  }));

let a: KnowledgeTenant;
let other: KnowledgeTenant;
let session: TestSession;
let publicId: string;
let internalId: string;

/** Sets `ai.sends` of the tenant. */
const setSends = (t: KnowledgeTenant, value: AiSends) =>
  inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.module_settings (tenant_id, module, key, value)
       values ($1::uuid, 'knowledge', 'ai.sends', $2::text::jsonb)
       on conflict (tenant_id, module, key)
         do update set value = excluded.value, cleared_at = null`,
      [tx.tenantId, JSON.stringify(value)],
    ),
  );

async function searched(): Promise<string[]> {
  const res = (await app.as(session, a.host).call('knowledge.search', { query: QUESTION })) as {
    status: number;
    data: { facts: { id: string }[] };
  };
  expect(res.status).toBe(200);
  return res.data.facts.map((f) => f.id).sort();
}

const ids = (facts: readonly { id: string }[]) => facts.map((f) => f.id);

beforeAll(async () => {
  [a, other] = await Promise.all([knowledgeTenant('kor'), knowledgeTenant('koo')]);
  [publicId, internalId] = (await seedFacts(a, pair('ours'))) as [string, string];
  await seedFacts(other, pair('SECRET'));
  session = await signInAs(a.email, a.host);
}, 120_000);

describe('the old names at each setting of ai.sends', () => {
  it('give only the public fact unless it is off; the search gives both at every setting', async () => {
    // First with no row at all, as in a workspace whose administrator never set it.
    for (const sends of [null, ...AI_SENDS_VALUES]) {
      if (sends !== null) await setSends(a, sends);
      const name = sends ?? 'not set';
      const expected = sends === 'off' ? [] : [publicId];
      expect(ids(await coreFacts(a.tenantId)), name).toEqual(expected);
      expect(ids(await retrieveKnowledge(a.tenantId, QUESTION)), name).toEqual(expected);
      expect(await searched(), name).toEqual([publicId, internalId].sort());
    }
  });

  it('never give a fact of another tenant', async () => {
    await setSends(a, 'all');
    const answers = [
      await coreFacts(a.tenantId),
      await retrieveKnowledge(a.tenantId, `${QUESTION} SECRET`),
    ];
    for (const answer of answers) {
      expect(ids(answer)).toEqual([publicId]);
      expect(JSON.stringify(answer)).not.toContain('SECRET');
    }
    expect(await searched()).toEqual([publicId, internalId].sort());
  });
});

describe('the old names without knowledge.core', () => {
  it('give nothing, though the workspace holds facts', async () => {
    const email = `${unique('o')}@knowledge.test`;
    const tenant = await seedTenant({ subdomain: unique('kon'), plan: 'standard', users: [email] });
    const plain = { ...a, tenantId: tenant.tenantId, db: getTenantDb(tenant.tenantId) };
    await seedFacts(plain, pair('plain'));
    expect(await coreFacts(tenant.tenantId)).toEqual([]);
    expect(await retrieveKnowledge(tenant.tenantId, QUESTION)).toEqual([]);
  });
});
