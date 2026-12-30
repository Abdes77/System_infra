// `/personal-switch`: the stop of the personal layer for ALL companies, part by part (owner's staff,
// docs/design/part-47.md section 8). Needs `jobs.manage`, the permission of `personalSwitch.get` and
// `.set`; without it nothing is asked. This file reads and writes; `personal-switch-view.tsx` draws
// what it is handed.
//
// `set` takes all four values and names no version. So the state is read again right before it is
// sent: when it is not the one the question was asked about, nothing is sent, and a stop that a
// colleague made meanwhile is not lifted. A change within the same moment is still possible.
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, meQuery } from '../../api';
import { sameSession } from '../../staff-session';
import { PersonalSwitchView, type SwitchNotice, type SwitchQuestion } from './personal-switch-view';
import { changedValues, personalSwitchQuery, sameValues, valuesOf } from './queries';

export function PersonalSwitchPage() {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const allowed = me.data?.permissions.includes('jobs.manage') ?? false;
  const current = useQuery({ ...personalSwitchQuery(), enabled: allowed });
  const [question, setQuestion] = useState<SwitchQuestion | null>(null);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<SwitchNotice | null>(null);

  const change = useMutation({
    mutationFn: async (asked: { question: SwitchQuestion; reason: string }) => {
      const isMine = sameSession();
      const now = await api.personalSwitch.get();
      // Another staff member signed in meanwhile: this is not theirs to send.
      if (!isMine()) throw new Error('Somebody else is signed in');
      if (!sameValues(now, asked.question.seen)) return { stored: false, state: now };
      const state = await api.personalSwitch.set({
        ...changedValues(asked.question.seen, asked.question.change),
        reason: asked.reason,
      });
      return { stored: true, state };
    },
    onMutate: sameSession,
    onSuccess: async (answer, asked, isMine) => {
      if (!isMine()) return;
      // A reading still under way may be older than this answer.
      await queryClient.cancelQueries({ queryKey: personalSwitchQuery().queryKey });
      if (!isMine()) return;
      queryClient.setQueryData(personalSwitchQuery().queryKey, answer.state);
      setNotice(answer.stored ? asked.question.change : 'changed');
      setQuestion(null);
    },
  });
  /** Set at the click: a second one before the button is drawn disabled sends nothing. */
  const sending = useRef(false);
  useEffect(() => {
    if (!change.isPending) sending.current = false;
  }, [change.isPending, change.submittedAt]);

  return (
    <PersonalSwitchView
      state={
        me.data && !allowed
          ? 'notAllowed'
          : // What stood before a reading that failed is not shown as what stands; an open question is kept.
            current.data && (question || !current.isError)
            ? current.data
            : (me.isError || current.isError) && !me.isFetching && !current.isFetching
              ? 'failed'
              : 'loading'
      }
      notice={notice}
      question={question}
      reason={reason}
      sending={change.isPending}
      problem={change.isError ? t('personalSwitch.ask.failed') : null}
      onAsk={(asked) => {
        if (!current.data) return;
        change.reset();
        setNotice(null);
        setReason('');
        setQuestion({ change: asked, seen: valuesOf(current.data) });
      }}
      onReason={setReason}
      // What is on its way cannot be taken back: the question stays until it is answered.
      onCancel={() => {
        if (sending.current) return;
        setQuestion(null);
        // The change that failed may be stored all the same, when only its answer was lost.
        if (change.isError) void current.refetch();
      }}
      onConfirm={() => {
        if (!question || sending.current) return;
        sending.current = true;
        change.mutate({ question, reason: reason.trim() });
      }}
      onRetry={() => void (me.data ? current.refetch() : me.refetch())}
    />
  );
}
