// The switch of every website of every company (`sites.getSwitch/switch`). `switch-view.tsx` draws.
// `expected` is the state the question was asked about: when somebody else turned the switch
// meanwhile nothing is sent twice; the new state is shown and has to be asked about anew.
import type { SiteSwitch } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { sameSession } from '../../staff-session';
import { useMay } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import type { ToldMessage } from '../catalogue/parts';
import { refusalOf, switchQuery } from './queries';
import { SiteSwitchView } from './switch-view';

export function SitesSwitch() {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const maySwitch = useMay('sites.switch');
  const current = useQuery(switchQuery());
  const [told, setTold] = useState<ToldMessage | null>(null);
  const [asked, setAsked] = useState({ open: false, seen: true });
  const [problem, setProblem] = useState<string | undefined>();
  const [reasonProblem, setReasonProblem] = useState<string | undefined>();
  /** The state that the last change made; its sentence goes when somebody else turns the switch. */
  const [made, setMade] = useState<boolean | null>(null);
  const close = () => setAsked((last) => ({ ...last, open: false }));

  const sameStaff = useSameStaff(asked.open);
  const turn = useMutation({
    mutationFn: async (input: { on: boolean; expected: boolean; reason: string }) => {
      await sameStaff();
      return api.staff.sites.switch(input);
    },
    onMutate: sameSession,
    onSuccess: async (state: SiteSwitch, _input, isMine) => {
      // Somebody else is signed in by now: this is no news for them, and their reading goes on.
      if (!isMine()) return;
      // A reading still under way may be older than this answer.
      await client.cancelQueries({ queryKey: switchQuery().queryKey });
      if (!isMine()) return;
      client.setQueryData(switchQuery().queryKey, state);
      close();
      setMade(state.on);
      setTold({ tone: 'done', text: t(state.on ? 'sites.switch.doneOn' : 'sites.switch.doneOff') });
    },
    onError: (error) => {
      void client.invalidateQueries({ queryKey: switchQuery().queryKey });
      const refused = refusalOf(error);
      if (refused?.field === 'reason') {
        setReasonProblem(
          t([`sites.reason.${refused.code}`, 'sites.refused'], { code: refused.code }),
        );
        return;
      }
      if (refused?.code === 'other_staff' || refused?.code === 'who_unread') {
        setProblem(t(`pageParts.issue.${refused.code}`));
        return;
      }
      close();
      setTold({
        tone: 'warning',
        text: refused
          ? t([`sites.switch.refused.${refused.code}`, 'sites.refused'], { code: refused.code })
          : t('sites.switch.noAnswer'),
      });
    },
  });

  return (
    <SiteSwitchView
      current={{
        data: current.data,
        error: current.error,
        isError: current.isError,
        refetch: current.refetch,
        staleSince: current.isRefetchError ? current.dataUpdatedAt : null,
      }}
      told={told?.tone === 'done' && current.data?.on !== made ? null : told}
      onAsk={
        maySwitch
          ? ({ on }) => {
              setTold(null);
              setProblem(undefined);
              setReasonProblem(undefined);
              setAsked({ open: true, seen: on });
            }
          : null
      }
      question={{
        open: asked.open,
        on: !asked.seen,
        busy: turn.isPending,
        problem,
        reasonProblem,
        onClose: close,
        onConfirm: (reason) => {
          setProblem(undefined);
          setReasonProblem(undefined);
          turn.mutate({ on: !asked.seen, expected: asked.seen, reason });
        },
      }}
    />
  );
}
