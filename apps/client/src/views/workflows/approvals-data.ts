// What the approval pages read and write, apart from what they draw (so that a block can take it
// over, docs/design/part-60.md). A read is an ordinary query of the app's cache, which is emptied
// for another user; the decision, and every read it asks for, goes through the `ownWork` of the
// person who opened the page.
import { newId } from '@erp/db/id';
import {
  infiniteQueryOptions,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, sameUser } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { type WorkflowProblem, workflowProblem } from './errors';

export type ApprovalItem = Awaited<ReturnType<typeof api.approvals.list>>['items'][number];
export type Approval = Awaited<ReturnType<typeof api.approvals.get>>;
export type ApprovalFilter = 'open' | 'decided';
export type Decision = 'approve' | 'reject';

/** Characters (code points) of a comment the server takes. */
export const COMMENT_MAX = 1000;

const APPROVALS_KEY = ['approvals'] as const;

const listQuery = (filter: ApprovalFilter) =>
  infiniteQueryOptions({
    queryKey: [...APPROVALS_KEY, 'list', filter],
    queryFn: ({ pageParam }) =>
      api.approvals.list({ filter, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

/** The route's data loader: the open approvals before the page shows, for who may have any. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.locked || !me.features.includes('workflows.approvals')) return;
  const query = listQuery('open');
  await loadFresh(query.queryKey, () => client.prefetchInfiniteQuery(query));
}

export function useApprovals(filter: ApprovalFilter) {
  return useInfiniteQuery(
    {
      ...listQuery(filter),
      // The loader has just read the open ones, or left its error here for the page.
      ...(filter === 'open' ? { refetchOnMount: false, retryOnMount: false } : {}),
    },
    queryClient,
  );
}

/** Whether the server has said that this workspace has no approvals; it asks nothing itself. */
export function useNoApprovals(filter: ApprovalFilter): boolean {
  const { error } = useInfiniteQuery({ ...listQuery(filter), enabled: false }, queryClient);
  return errorCode(error) === 'NOT_FOUND';
}

export function useApproval(id: string) {
  return useQuery(
    {
      queryKey: [...APPROVALS_KEY, 'one', id],
      queryFn: () => api.approvals.get({ id }),
      refetchOnMount: 'always',
    },
    queryClient,
  );
}

/** An id of no approval of this person: unknown, somebody else's, or no id at all. */
export const isGone = (error: unknown): boolean =>
  errorCode(error) === 'NOT_FOUND' || errorCode(error) === 'VALIDATION';

interface Press {
  decision: Decision;
  comment: string;
  commandId: string;
}

/** No answer of the server: the request may or may not have reached it. */
const unanswered = (error: unknown): boolean =>
  errorCode(error) === undefined || ((error as { status?: number }).status ?? 0) >= 500;

/**
 * The decision on approval `id`. One command id is made for a press and kept until the server
 * answers it, so the same press sent again is the same command. Nothing is sent in the name of
 * another person who has signed in since, and after an answer nothing is said, read again or handed
 * on (`onDecided`) to him.
 */
export function useDecide(
  id: string,
  work: OwnWork,
  userId: string,
  onDecided: (decision: Decision) => void,
): {
  decide: (decision: Decision, comment: string) => void;
  /** True while the decision is on its way, and once it is taken. */
  pending: boolean;
  problem: WorkflowProblem | null;
  /** The server no longer knows this approval of this person. */
  gone: boolean;
} {
  const held = useRef<Press | null>(null);
  // Drops a second press at once, before the buttons are drawn as busy. A decision that was taken
  // keeps it: the page still stands until the list has loaded, and asks nothing more.
  const running = useRef(false);
  const [problem, setProblem] = useState<WorkflowProblem | null>(null);
  const [gone, setGone] = useState(false);

  /** The approval, both lists and the number at the menu. */
  const readAgain = () => {
    void work.cache.invalidateQueries({ queryKey: APPROVALS_KEY, refetchType: 'all' });
    void work.cache.invalidateQueries({ queryKey: meQuery().queryKey, exact: true });
  };

  const mutation = useMutation(
    {
      mutationFn: async ({ decision, comment, commandId }: Press) => {
        if (!(await sameUser(work, userId))) return null;
        return work.api.approvals.decide({
          id,
          decision,
          ...(comment.trim() === '' ? {} : { comment }),
          commandId,
        });
      },
      onSuccess: (answer, { decision }) => {
        if (answer === null || !work.cache.mine()) return;
        held.current = null;
        readAgain();
        onDecided(decision);
      },
      onError: (error) => {
        if (!work.cache.mine()) return;
        if (!unanswered(error)) held.current = null;
        if (errorCode(error) === 'NOT_FOUND') setGone(true);
        else setProblem(workflowProblem(error));
        // Somebody else, or the engine, has been here: what stands now is read.
        if (errorCode(error) === 'CONFLICT' || errorCode(error) === 'NOT_FOUND') readAgain();
      },
      onSettled: (_answer, error) => {
        if (error) running.current = false;
      },
    },
    queryClient,
  );

  const decide = (decision: Decision, comment: string) => {
    if (running.current) return;
    running.current = true;
    const before = held.current;
    const same = before?.decision === decision && before.comment === comment;
    held.current = { decision, comment, commandId: same ? before.commandId : newId() };
    setProblem(null);
    mutation.mutate(held.current);
  };

  return { decide, pending: mutation.isPending || mutation.isSuccess, problem, gone };
}
