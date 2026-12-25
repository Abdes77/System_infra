// A lead opened over the stand-in, for the tests of the writes: its timeline in one component, what
// is typed for it in another, and the calls. Fake timers must be on.
import type { InboxAccess, InboxDraft, InboxMessageItem, InboxTimelineState } from '@erp/blocks';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { flush, tick } from '../data/helpers.tsx';
import { type Access, fieldIdOf } from '../mount-block.tsx';
import { mountInbox } from './mount-inbox.tsx';
import type { StandIn } from './stand-in.ts';

/** Past the two repeats of a write without an answer (500 ms and 1 s). */
export const REPEATS_MS = 1_600;

export const bodyOf = (item: InboxMessageItem | undefined): unknown =>
  item?.row.values[fieldIdOf('inbox_message', 'body')];

export async function openLead(
  standIn: StandIn,
  leadId: string,
  options: { client?: QueryClient; access?: Access; also?: (inbox: InboxAccess) => void } = {},
) {
  let typed: ReturnType<InboxAccess['useDraft']> | undefined;
  const mounted = await mountInbox(
    standIn,
    (inbox) => ({ inbox, timeline: inbox.useTimeline(leadId) }),
    {
      ...(options.client ? { client: options.client } : {}),
      ...(options.access ? { access: options.access } : {}),
      beside(inbox) {
        typed = inbox.useDraft(leadId);
        options.also?.(inbox);
      },
    },
  );
  const draft = (): InboxDraft => (typed as NonNullable<typeof typed>)[0];
  return {
    ...mounted,
    inbox: (): InboxAccess => mounted.now().inbox,
    timeline: (): InboxTimelineState => mounted.now().timeline,
    bodies: (): unknown[] => mounted.now().timeline.messages.map(bodyOf),
    draft,
    type: (patch: Partial<InboxDraft>): Promise<void> =>
      act(async () => (typed as NonNullable<typeof typed>)[1](patch)),
    /** Makes a call and lets `ms` pass; answers with what it came to, a rejection included. */
    async after<T>(call: (inbox: InboxAccess) => Promise<T>, ms = 1): Promise<T> {
      let settled: { value: T } | { error: unknown } | undefined;
      await act(async () => {
        call(mounted.now().inbox).then(
          (value) => {
            settled = { value };
          },
          (error: unknown) => {
            settled = { error };
          },
        );
      });
      await tick(ms);
      await flush();
      if (!settled) throw new Error('the call has not ended');
      if ('error' in settled) throw settled.error;
      return settled.value;
    },
  };
}
export type OpenLead = Awaited<ReturnType<typeof openLead>>;
