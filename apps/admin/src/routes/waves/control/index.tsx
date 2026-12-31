// What staff do with one upgrade in waves (QU19.5): start, pause, resume, cancel, take back, and how
// far the server is. This file holds the calls; `control-view.tsx` draws what it is handed. Nothing
// is called before its question is confirmed.
import type { RolloutDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode } from '../../../api';
import { conflictReason, issueText } from '../../../views/page-parts';
import { useSameStaff } from '../../../views/same-staff';
import { ROLLOUTS_KEY, waveQuery, waveTargetsKey, waveTargetsQuery } from '../queries';
import { ControlView } from './control-view';
import { type Action, type Question, touchedFilter, type Whom } from './questions';
import { TAKE_BACK_MAX, type TakeBackEnd, type TakeBackProgress, takeBack } from './take-back';

/** As many customers as a question names. */
const NAMED = 10;

/** Resolves after `ms`, or at once when `signal` is aborted. */
const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

const call = (action: Action, rolloutId: string, reason: string) => {
  switch (action) {
    case 'start':
      return api.rollouts.start({ rolloutId });
    case 'pause':
      return api.rollouts.pause({ rolloutId, reason });
    case 'resume':
      return api.rollouts.resume({ rolloutId });
    case 'cancel':
      return api.rollouts.cancel({ rolloutId });
  }
};

export function WaveControl({
  rollout,
  template,
  readAt,
  stale,
}: {
  rollout: RolloutDetail;
  /** The template's name, or its id for a reader who may not read templates. */
  template: string;
  /** When the shown answer came from the server (ms). */
  readAt: number;
  /** The newest read failed. */
  stale: boolean;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const rolloutId = rollout.id;
  const name = t('waves.name', { template, version: rollout.targetVersion });
  const readAgain = () => client.invalidateQueries({ queryKey: ROLLOUTS_KEY });

  // The customers were last read before their counts changed. While planning they are read with the
  // upgrade, and the page itself reads them after a change of its state.
  const counts = JSON.stringify(rollout.counts);
  const before = useRef({ counts, state: rollout.state });
  useEffect(() => {
    const { current: was } = before;
    before.current = { counts, state: rollout.state };
    if (was.counts !== counts && was.state === rollout.state && rollout.state !== 'planning') {
      void client.invalidateQueries({ queryKey: waveTargetsKey(rolloutId) });
    }
  }, [counts, rollout.state, client, rolloutId]);

  // ---------- the question and the four actions ----------
  // The question stays when it closes: the closing dialog is still on screen.
  const [asked, setAsked] = useState<{ question: Question; open: boolean; opening: number }>({
    question: { action: 'start' },
    open: false,
    opening: 0,
  });
  const sameStaff = useSameStaff(asked.open);
  const [said, setSaid] = useState('');
  const [conflict, setConflict] = useState('');
  const close = () => setAsked((now) => ({ ...now, open: false }));

  const filter = touchedFilter(asked.question);
  const names = useQuery({
    // Each opening reads anew: names of an earlier question are never shown.
    queryKey: [...waveTargetsKey(rolloutId), 'names', asked.opening],
    queryFn: () => api.rollouts.targets({ rolloutId, ...filter, limit: NAMED }),
    enabled: asked.open && filter !== null,
    gcTime: 0,
  });

  const act = useMutation({
    mutationFn: async ({ action, reason }: { action: Action; reason: string }) => {
      await sameStaff();
      return call(action, rolloutId, reason);
    },
    onSuccess: (answer, { action }) => {
      // The answer is the newest state: the page shows it as the question closes.
      client.setQueryData(waveQuery(rolloutId).queryKey, (now) =>
        now ? { ...now, ...answer } : now,
      );
      close();
      setSaid(t(`wavesRun.said.${action}`, { name }));
      void readAgain();
    },
    onError: (error) => {
      if (conflictReason(error) !== null) {
        close();
        setConflict(t(issueText('wavesRun', error).problem ?? []));
      }
      // Also after an answer that was lost: the server may have done it.
      void readAgain();
    },
  });

  const ask = (question: Question) => {
    act.reset();
    setSaid('');
    setConflict('');
    setAsked((now) => ({ question, open: true, opening: now.opening + 1 }));
  };

  // ---------- taking back ----------
  const [choosing, setChoosing] = useState(false);
  const [taking, setTaking] = useState<TakeBackProgress | TakeBackEnd | null>(null);
  const run = useRef<AbortController | null>(null);
  // Closing the page stops after the call under way.
  useEffect(() => () => run.current?.abort(), []);

  const applied = useInfiniteQuery({
    ...waveTargetsQuery(rolloutId, { state: 'applied' }),
    enabled: choosing,
  });
  const customers = [
    ...new Map(
      applied.data?.pages.flatMap((page) => page.items).map((x) => [x.tenantId, x]),
    ).values(),
  ];

  const take = async (whom: Whom) => {
    if (run.current) return;
    const control = new AbortController();
    run.current = control;
    const chosen = whom.from === 'chosen' ? new Set(whom.customers.map((x) => x.tenantId)) : null;
    let done = 0;
    const end = await takeBack({
      list: async (cursor) => {
        const page = await api.rollouts.targets({
          rolloutId,
          state: 'applied',
          ...(whom.from === 'wave' ? { wave: whom.wave } : {}),
          ...(cursor ? { cursor } : {}),
          limit: TAKE_BACK_MAX,
        });
        return chosen ? { ...page, items: page.items.filter((x) => chosen.has(x.tenantId)) } : page;
      },
      sameStaff,
      rollback: (tenantIds) => api.rollouts.rollback({ rolloutId, tenantIds }),
      wait,
      signal: control.signal,
      onProgress: (progress) => {
        setTaking(progress);
        if (progress.done === done) return;
        done = progress.done;
        void client.invalidateQueries({ queryKey: waveQuery(rolloutId).queryKey });
      },
    });
    run.current = null;
    setTaking(end);
    void readAgain();
  };

  return (
    <ControlView
      rollout={rollout}
      name={name}
      readAt={new Date(readAt).toISOString()}
      stale={stale}
      said={said}
      conflict={conflict}
      onReadAgain={() => void readAgain()}
      onAsk={ask}
      question={{
        ...asked,
        names: {
          data: filter === null ? [] : names.data?.items,
          failed: names.isError,
          retry: () => void names.refetch(),
        },
        busy: act.isPending,
        problem:
          act.error === null || conflictReason(act.error) !== null
            ? undefined
            : t(issueText('wavesRun', act.error).problem ?? []),
        onClose: close,
        onConfirm: (reason) => {
          const { question } = asked;
          if (question.action !== 'takeBack')
            return act.mutate({ action: question.action, reason });
          close();
          void take(question.whom);
        },
      }}
      taking={taking}
      onStop={() => run.current?.abort()}
      onChoosing={setChoosing}
      applied={{
        list: {
          data: applied.data ? customers : undefined,
          error: applied.error,
          // A page that could not be added is said at its button.
          isError: applied.isError && !applied.isFetchNextPageError,
          refetch: applied.refetch,
          staleSince: applied.isRefetchError ? applied.dataUpdatedAt : null,
          refused: errorCode(applied.error) === 'FORBIDDEN',
        },
        more: applied.hasNextPage
          ? {
              busy: applied.isFetchingNextPage,
              failed: applied.isFetchNextPageError,
              onLoad: () => void applied.fetchNextPage(),
            }
          : null,
      }}
    />
  );
}
