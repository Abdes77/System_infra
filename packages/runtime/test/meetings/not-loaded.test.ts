// The calls while the later chunk cannot be loaded: nothing was sent, and that is known.
import type { MeetingsAccess } from '@erp/blocks';
import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { createMeetingsAccess } from '../../src/data/meetings.ts';
import type { RuntimeApi } from '../../src/index.ts';

vi.mock('../../src/data/meetings/access.ts', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

it('book answers that it is refused, and cancel rejects with a refusal', async () => {
  const called = vi.fn();
  const meetings = createMeetingsAccess({
    api: { schedule: { book: called, cancel: called } } as unknown as RuntimeApi,
    client: new QueryClient(),
    tenantId: 't1',
    userId: 'u1',
    features: ['schedule.core'],
    mayCustomize: false,
  }) as MeetingsAccess;
  const error = { refusal: 'UNKNOWN', noAnswer: false };
  await expect(
    meetings.book({ slotId: 's', title: 'x', customer: { name: 'Ada' } }),
  ).resolves.toMatchObject({ result: 'refused', error });
  await expect(meetings.cancel('b')).rejects.toMatchObject(error);
  expect(called).not.toHaveBeenCalled();
});
