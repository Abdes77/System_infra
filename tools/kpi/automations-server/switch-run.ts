// KSI 11, the process that runs: like a worker it lives through all rounds and remembers what it
// has read. It takes the database's clock, then begins a run through `withVersion`, and says which
// version it got and what the process now knows about `freeze`: without an open trial no version
// depends on that switch, so a run alone would not show it.
import { withConn } from '../../../packages/db/src/testing.ts';
import { registerAutomation, withVersion } from '../../../packages/server/src/automations/index.ts';
import { rememberedState } from '../../../packages/server/src/automations/memory.ts';
import { serve, switchDefinitions } from './child.ts';

for (const def of switchDefinitions()) registerAutomation(def, { results: async () => [] });

await withConn('client', 'platform', async (clock) => {
  await clock.query('select 1');
  serve(async ({ tenantId, key }: { tenantId: string; key: string }) => {
    const [now] = await clock.query<{ at: number }>(
      'select (extract(epoch from clock_timestamp()) * 1000000)::float8 as at',
    );
    const { signal } = new AbortController();
    const got = await withVersion({ tenantId, key, unit: 'unit', signal }, async (v) => ({
      number: v.number,
      text: v.content.prompt,
    }));
    return { begunAt: now?.at, ...got, freeze: rememberedState(key, tenantId)?.freeze ?? null };
  });
  // The connection stays open until the parent ends this process.
  await new Promise(() => {});
});
