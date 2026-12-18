// Asks one real question of the chat against seeded data, and one text answer through `askText`
// (T13CS01). Run with `pnpm test:live ai`; skipped without ANTHROPIC_API_KEY and AI_MODEL. The eu
// case (T13CS08) asks one text answer on Amazon Bedrock; skipped unless all four AI_BEDROCK_* are set.
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { askText } from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, answer, crmWorkspace, DEAL, NAME, STAGE } from '../procedures/support.ts';

const ready = Boolean(process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL);
const euReady = Boolean(
  process.env.AI_BEDROCK_REGION &&
    process.env.AI_BEDROCK_MODEL &&
    process.env.AI_BEDROCK_ACCESS_KEY_ID &&
    process.env.AI_BEDROCK_SECRET_ACCESS_KEY,
);

describe.skipIf(!ready)('live chat', () => {
  it('answers how many deals exist from the seeded records, through the tools', async () => {
    const ws = await crmWorkspace();
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        'ai.chat',
      ]);
      await c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1, '{"ai.chat": true}'::jsonb)
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || '{"ai.chat": true}'::jsonb`,
        [ws.tenantId],
      );
    });
    const client = testApp().as(ws.members.admin.session, ws.host);
    for (const name of ['Live one', 'Live two', 'Live three']) {
      const created = await answer(
        client.call('records.create', {
          typeId: DEAL,
          values: { [NAME]: name, [STAGE]: 'lead', [AMOUNT]: { amount: 1000, currency: 'EUR' } },
        }),
      );
      expect(created.status).toBe(200);
    }
    const res = await answer<{ answer: string; stopped: string }>(
      client.call('ai.ask', {
        messages: [{ role: 'user', content: 'How many deals do we have? Answer with the number.' }],
      }),
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.stopped).toBe('done');
    expect(res.data.answer).toMatch(/\b3\b|three/i);
  }, 120_000);

  it('gives one text answer through askText, with usage, the model that answered and the stop', async () => {
    const reply = await askText({
      task: 'chat',
      system: 'Answer with one word.',
      user: 'What colour is a clear daytime sky?',
    });
    expect(reply.text).toMatch(/blue/i);
    expect(reply.stop).toBe('end');
    expect(reply.model).not.toBe('mock');
    expect(reply.usage.input).toBeGreaterThan(0);
    expect(reply.usage.output).toBeGreaterThan(0);
    expect(reply.tokens).toBe(reply.usage.input + reply.usage.output);
  }, 120_000);
});

describe.skipIf(!euReady)('live eu route', () => {
  it('gives one text answer through askText on Amazon Bedrock in the EU region', async () => {
    const reply = await askText({
      task: 'chat',
      system: 'Answer with one word.',
      user: 'What colour is a clear daytime sky?',
      route: 'eu',
    });
    expect(reply.text).toMatch(/blue/i);
    expect(reply.model).not.toMatch(/^mock/);
    expect(reply.tokens).toBe(reply.usage.input + reply.usage.output);
  }, 30_000);
});
