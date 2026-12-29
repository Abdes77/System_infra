// Every name a standard block reads ahead (`BlockDefinition.ahead`) is offered by the data layer: an
// unknown one reads nothing and says nothing.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { expect, it, vi } from 'vitest';

const offered = vi.hoisted(() => new Set<string>());
vi.mock('../../src/data/ahead.ts', async (original) => ({
  ...(await original<typeof import('../../src/data/ahead.ts')>()),
  offerAhead: (name: string) => void offered.add(name),
}));

it('the names of the standard blocks are the ones that are offered', async () => {
  await import('../../src/index.ts');
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const id = { value: '0190a2c4-0000-7000-8000-0000000000f1' };
  const named = (type: string, settings: object) => {
    const def = registry.get(type);
    return def?.ahead?.(def.migrate(settings, 1)) ?? [];
  };
  expect(named('inboxConversation', { leadId: id })).toEqual(['inbox']);
  expect(named('inboxLeads', {})).toEqual(['inbox.leads']);
  expect(named('meetings', {})).toEqual(['meetings.upcoming']);
  expect(named('meetings', { bookingId: id })).toEqual([]);
  expect([...offered].sort()).toEqual(['inbox', 'inbox.leads', 'meetings.upcoming']);
});
