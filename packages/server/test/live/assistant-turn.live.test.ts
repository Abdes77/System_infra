// Goes on with a turn of the assistant once with the real model (TAS1S03b): the provider must take the
// calls of an earlier call back as messages whose ids are ours and that hold no thinking. Run with
// `pnpm test:live assistant-turn`; skipped without ANTHROPIC_API_KEY and AI_MODEL.
import { describe, expect, it } from 'vitest';
import { digestOf } from '../../src/ai/conversations.ts';
import { callClock } from '../../src/assistant/turns/budget.ts';
import { runCall } from '../../src/assistant/turns/call.ts';
import { resumeTurn } from '../../src/assistant/turns/resume.ts';
import { UsageCounters } from '../../src/usage.ts';
import { contextOf } from '../ai/actions-support.ts';
import { leasedTurn } from '../assistant/turns-support.ts';
import { crmWorkspace, DEAL, NAME, STAGE } from '../procedures/support.ts';

const ready = Boolean(process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL);

describe.skipIf(!ready)('going on with a turn, live', () => {
  it('answers from what an earlier call read, without reading it again', async () => {
    const ws = await crmWorkspace();
    const { userId } = ws.members.admin;
    const ctx = await contextOf(ws, ws.members.admin, [], { usage: new UsageCounters() });
    await ctx.store.create(DEAL, { values: { [NAME]: 'Harbour crane', [STAGE]: 'lead' } });
    const actor = { userId, staffId: null, requestId: 'test.live-turn' };
    const held = await leasedTurn(
      { tenantId: ws.tenantId, db: ws.db, userId, actor },
      {
        text: 'What is the name of our only deal? Answer with the name.',
        accessDigest: digestOf(ctx),
        calls: [
          { name: 'totals', input: { typeId: DEAL }, outcome: 'invalid_input' },
          { name: 'list_records', input: { typeId: DEAL }, outcome: 'read' },
        ],
      },
    );
    const startedAt = Date.now();
    const got = await resumeTurn(ctx, held, callClock(startedAt));
    if ('ended' in got) throw new Error(got.ended);
    expect(JSON.stringify(got.messages)).toContain('Harbour crane');
    const outcome = await runCall(
      ctx,
      { lease: held.lease, startedAt, ...got },
      { state: async () => ({ mode: 'on', featuresOn: true }), text: async () => 'Stopped.' },
    );
    expect(outcome).toMatchObject({ kind: 'answer', stopped: 'done' });
    expect(outcome).toMatchObject({ text: expect.stringMatching(/harbour crane/i) });
  }, 120_000);
});
