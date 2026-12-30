// The part "Releases" of `/catalogue`: reads the releases and puts one into use
// (`finder.catalogue.list/activate`). `releases-view.tsx` draws. What is sent is the `content` of the
// row as it was shown when the question opened, and a refusal is never sent again by itself.
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useMay } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import type { ToldMessage } from './parts';
import { CATALOGUE_KEY, refusalsOf, refusedKeys, releasesQuery } from './queries';
import { inUseOf, ReleasesView, type ReleasesViewProps } from './releases-view';

export function Releases() {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const mayManage = useMay('advertising.manage');
  const list = useQuery(releasesQuery());
  const releases = list.data?.releases;

  const [told, setTold] = useState<ToldMessage | null>(null);
  const [about, setAbout] = useState<ReleasesViewProps['question']['about']>(null);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();

  const sameStaff = useSameStaff(open);
  const activate = useMutation({
    mutationFn: async (input: { release: string; content: string; reason: string }) => {
      await sameStaff();
      return api.finder.catalogue.activate(input);
    },
    onSuccess: ({ release, previous }) => {
      setOpen(false);
      setTold({
        tone: 'done',
        text:
          previous === release
            ? t('catalogue.use.already')
            : previous === null
              ? t('catalogue.use.doneFirst', { release })
              : t('catalogue.use.done', { release, previous }),
      });
    },
    onError: (error, { release }) => {
      const refusals = refusalsOf(error);
      const reason = refusals?.find((one) => one.field === 'reason');
      if (reason) {
        setProblem(
          t([`catalogue.reason.${reason.code}`, 'catalogue.refused'], { code: reason.code }),
        );
        return;
      }
      setOpen(false);
      const code = refusals?.[0]?.code;
      setTold({
        tone: 'warning',
        text: code
          ? t(refusedKeys('use', code), { code, release })
          : t('catalogue.use.noAnswer', { release }),
      });
    },
    onSettled: () => void client.invalidateQueries({ queryKey: CATALOGUE_KEY }),
  });

  return (
    <ReleasesView
      list={{
        data: releases,
        error: list.error,
        isError: list.isError,
        refetch: list.refetch,
        staleSince: list.isRefetchError ? list.dataUpdatedAt : null,
      }}
      told={told}
      onAsk={
        mayManage
          ? (comes) => {
              setAbout({ comes, inUse: inUseOf(releases ?? []) });
              setTold(null);
              setProblem(undefined);
              setOpen(true);
            }
          : null
      }
      question={{
        open,
        about,
        busy: activate.isPending,
        problem,
        onClose: () => setOpen(false),
        onConfirm: (reason) => {
          if (!about) return;
          const { release, content } = about.comes;
          setProblem(undefined);
          activate.mutate({ release, content, reason });
        },
      }}
    />
  );
}
