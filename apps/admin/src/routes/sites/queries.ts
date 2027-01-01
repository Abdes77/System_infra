// The queries of `/sites` (`sites.*` of the staff API), and what the server said when it refused
// something. Every key begins with `SITES_KEY`.
import { useTranslation } from '@erp/i18n';
import {
  infiniteQueryOptions,
  type QueryKey,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { sameSession } from '../../staff-session';
import { conflictReason } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import type { ToldMessage } from '../catalogue/parts';
import type { AskState } from './parts';
import type { ReportsShow, SiteFilters } from './words';

export const SITES_KEY = ['sites'];

export const sitesQuery = ({ status, flagged, address, tenant }: SiteFilters) =>
  infiniteQueryOptions({
    queryKey: [...SITES_KEY, 'list', { status, flagged, address, tenant }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.staff.sites.list({
        ...(status ? { status } : {}),
        ...(flagged ? { flagged: true } : {}),
        ...(address ? { address } : {}),
        ...(tenant ? { tenantId: tenant } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/** Another staff member may turn the switch: it is read again this often. */
export const SWITCH_REFRESH_MS = 60_000;

export const switchQuery = () =>
  queryOptions({
    queryKey: [...SITES_KEY, 'switch'],
    queryFn: () => api.staff.sites.getSwitch(),
    refetchInterval: SWITCH_REFRESH_MS,
  });

/**
 * Why the server refused, and so that it changed nothing: a code, and the field it is about. Null
 * when it gave no such answer: then nobody knows here whether the change was made.
 */
export function refusalOf(error: unknown): { field: string | null; code: string } | null {
  const code = errorCode(error);
  if (code === 'CONFLICT') return { field: null, code: conflictReason(error) ?? 'unknown' };
  if (code === 'VALIDATION') {
    const [issue] = issuesOf(error);
    return issue ? { field: issue.path, code: issue.code } : { field: null, code: 'unknown' };
  }
  if (code === 'FORBIDDEN' || code === 'NOT_FOUND') {
    return { field: null, code: code.toLowerCase() };
  }
  return null;
}

export const reportsKey = (show: ReportsShow) => [...SITES_KEY, 'reports', show];

export const reportsQuery = (show: ReportsShow) =>
  infiniteQueryOptions({
    queryKey: reportsKey(show),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.staff.sites.reports.list({
        ...(show === 'all' ? {} : { state: show }),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

/**
 * One question before a change, and what came of it. `about` is what the person saw when it opened
 * and what is sent with it. A refusal about the reason, another person signed in and an old sign-in
 * are said in the question, which stays; every other answer closes it and is told by the page.
 */
export function useQuestion<About, Result>({
  held,
  send,
  field = 'reason',
  done,
  refused,
  noAnswer,
  tell,
  reread,
}: {
  /** From when on what is shown belongs to one person, beside the time the question is open. */
  held?: boolean;
  send: (about: About, reason: string) => Promise<Result>;
  /** The field of the reason, as the server names it. */
  field?: 'reason' | 'note' | 'wish';
  /** Keeps what the server answered and says what happened. */
  done: (result: Result, about: About) => string;
  /** The sentence of one refusal of the server. */
  refused: (code: string, about: About) => string;
  noAnswer: string;
  tell: (told: ToldMessage | null) => void;
  /** What is read again when it is not known that the page shows what is so. */
  reread: readonly QueryKey[];
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const [asked, setAsked] = useState<{ open: boolean; about: About | null }>({
    open: false,
    about: null,
  });
  const [problem, setProblem] = useState<string | undefined>();
  const [reasonProblem, setReasonProblem] = useState<string | undefined>();
  const [signIn, setSignIn] = useState(false);
  const close = () => setAsked((last) => ({ ...last, open: false }));
  const readAgain = () => {
    for (const queryKey of reread) void client.invalidateQueries({ queryKey });
  };

  const sameStaff = useSameStaff(held || asked.open);
  const change = useMutation({
    mutationFn: async ({ about, reason }: { about: About; reason: string }) => {
      await sameStaff();
      return send(about, reason);
    },
    onMutate: sameSession,
    onSuccess: async (result, { about }, isMine) => {
      // Somebody else is signed in by now: this is no news for them, and their reading goes on.
      if (!isMine()) return;
      // A reading still under way may be older than this answer.
      for (const queryKey of reread) await client.cancelQueries({ queryKey });
      if (!isMine()) return;
      close();
      tell({ tone: 'done', text: done(result, about) });
    },
    onError: (error, { about }, isMine) => {
      if (errorCode(error) === 'SIGNIN_REQUIRED') {
        setSignIn(true);
        setProblem(t('sites.signIn.needed'));
        return;
      }
      const answer = refusalOf(error);
      if (answer?.field === field) {
        setReasonProblem(
          t([`sites.reason.${answer.code}`, 'sites.refused'], { code: answer.code }),
        );
        return;
      }
      if (answer?.code === 'other_staff' || answer?.code === 'who_unread') {
        setProblem(t(`pageParts.issue.${answer.code}`));
        return;
      }
      // Somebody else is signed in by now: nothing is read in their name, for it stands in a log.
      if (isMine?.() === false) return;
      readAgain();
      close();
      tell({ tone: 'warning', text: answer ? refused(answer.code, about) : noAnswer });
    },
  });

  const state: AskState = {
    open: asked.open,
    busy: change.isPending,
    problem,
    reasonProblem,
    onClose: close,
    onConfirm: (reason) => {
      setProblem(undefined);
      setReasonProblem(undefined);
      setSignIn(false);
      if (asked.about !== null) change.mutate({ about: asked.about, reason });
    },
  };
  return {
    state,
    about: asked.about,
    signIn,
    ask: (about: About) => {
      tell(null);
      setProblem(undefined);
      setReasonProblem(undefined);
      setSignIn(false);
      setAsked({ open: true, about });
    },
  };
}
