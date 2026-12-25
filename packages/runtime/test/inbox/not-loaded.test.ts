// The calls while the later chunk cannot be loaded: nothing was sent, and that is known.
import type { InboxAccess } from '@erp/blocks';
import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { createInboxAccess } from '../../src/data/inbox.ts';
import { ALL_FEATURES, createStandIn } from './stand-in.ts';

vi.mock('../../src/data/inbox/access.ts', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});

it('answers those that never reject, and rejects the others as a refusal', async () => {
  const s = createStandIn();
  const inbox = createInboxAccess({
    api: s.api,
    client: new QueryClient(),
    tenantId: 't1',
    userId: 'u1',
    features: ALL_FEATURES,
    mayCustomize: false,
  }) as Required<InboxAccess>;
  const error = { refusal: 'UNKNOWN', noAnswer: false };
  const refused = { result: 'refused', error };
  await expect(inbox.send('l', { conversationId: 'c', text: 'x' })).resolves.toMatchObject(refused);
  await expect(inbox.repeat('l', 'id')).resolves.toMatchObject(refused);
  await expect(inbox.approveDraft('l', 'm')).resolves.toMatchObject(refused);
  await expect(inbox.discardDraft('l', 'm')).resolves.toMatchObject(refused);
  await expect(inbox.retry('l', 'm')).rejects.toMatchObject(error);
  await expect(inbox.takeOver('l', 'c')).rejects.toMatchObject(error);
  expect(s.count()).toBe(0);
});
