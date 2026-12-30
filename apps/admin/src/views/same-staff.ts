// Whoever opened a form is the one who sends it. The staff shell stays drawn when somebody else signs
// in in another tab of the same browser, and the server only sees who is signed in when a change
// arrives: what one person typed, the reason too, would be stored as the other one's.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { meQuery } from '../api';

/** Shaped as an answer of the server that refuses, so a form says it where it says those. */
const refuse = (reason: 'other_staff' | 'who_unread'): Error =>
  Object.assign(new Error(`staff: ${reason}`), { code: 'CONFLICT', data: { reason } });

/**
 * The check a drawer, dialog or draft makes last before it sends. `open`: from when to when what
 * stands in it belongs to one person; while it is false, who the page is drawn for. The promise
 * throws, and nothing may be sent, when somebody else is signed in by now or when that cannot be
 * read (`pageParts.issue.other_staff`, `who_unread`). The one it finds is who the page is drawn for
 * from then on; a form that is open stays with the person who opened it.
 */
export function useSameStaff(open: boolean): () => Promise<void> {
  const client = useQueryClient();
  const shown = useQuery(meQuery()).data?.staffId;
  const opener = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!open) opener.current = undefined;
    else opener.current ??= shown;
  }, [open, shown]);
  return async () => {
    const by = opener.current ?? shown;
    // A read that is under way may be from before the other one signed in. Without a connection the
    // read fails at once: it is not kept, with the change behind it, for when there is one again.
    await client.cancelQueries({ queryKey: meQuery().queryKey, exact: true });
    const now = await client
      .fetchQuery({ ...meQuery(), staleTime: 0, networkMode: 'always' })
      .catch(() => null);
    if (!now || by === undefined) throw refuse('who_unread');
    if (now.staffId !== by) throw refuse('other_staff');
  };
}
