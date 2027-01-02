// The events that waited while a workspace was closed (`sendWaitingEvents`, procedures/reopen.ts): the
// staff process may not open the database of another region as the client role, so that half fails
// there (`WRONG_REGION`), and the staff events are sent all the same. Nothing here reaches a database.
import { WrongRegionError } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, expect, it, vi } from 'vitest';

const rebuildPointers = vi.hoisted(() => vi.fn());
vi.mock('@erp/jobs', async (original) => ({
  ...(await original<typeof import('@erp/jobs')>()),
  rebuildPointers,
}));
const { sendWaitingEvents } = await import('../../src/procedures/reopen.ts');

afterEach(() => {
  vi.restoreAllMocks();
});

it('a workspace of another region: its staff events are sent, and the log names the other half', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  rebuildPointers.mockImplementation(async ({ role }: { role: string }) => {
    if (role === 'client') throw new WrongRegionError('na1', 'na');
    return { tenants: 1, pointers: 1 };
  });
  const tenantId = newId();
  await sendWaitingEvents(tenantId);
  expect(rebuildPointers.mock.calls).toEqual([
    [{ tenantId, role: 'client' }],
    [{ tenantId, role: 'admin', topics: 'staff' }],
  ]);
  expect(log.mock.calls).toEqual([
    ['tenants.reopen_events_failed', { tenantId, role: 'client', code: 'WRONG_REGION' }],
  ]);
});

it('background work sends both halves by the reach of the database, each on its own', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  rebuildPointers.mockReset();
  rebuildPointers.mockRejectedValueOnce(new Error('the database is away'));
  const tenantId = newId();
  await sendWaitingEvents(tenantId, true);
  const byReach = { tenantId, role: 'admin', tenantRole: 'reach' };
  expect(rebuildPointers.mock.calls).toEqual([
    [{ ...byReach, topics: 'tenant' }],
    [{ ...byReach, topics: 'staff' }],
  ]);
  expect(log).toHaveBeenCalledOnce();
});
