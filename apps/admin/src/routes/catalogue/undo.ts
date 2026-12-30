// Undoing a change (`finder.changes.undo`), used by the changes and by "Put back" of a removed
// business: what is asked about, the one call, and what the server said. Everything on the page is
// read again after it, also after a refusal; nothing is sent again by itself.
import { useTranslation } from '@erp/i18n';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useSameStaff } from '../../views/same-staff';
import type { ToldMessage, UndoQuestion } from './parts';
import { CATALOGUE_KEY, refusalsOf, refusedKeys } from './queries';

/** `done` are the words after it; `tell` shows them, or takes the last ones away with null. */
export function useUndo<T>(done: string, tell: (told: ToldMessage | null) => void) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const [asked, setAsked] = useState<{ about: T; change: string } | null>(null);
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | undefined>();
  const sameStaff = useSameStaff(open);
  const undo = useMutation({
    mutationFn: async (input: { id: string; reason: string }) => {
      await sameStaff();
      return api.finder.changes.undo(input);
    },
    onSuccess: () => {
      setOpen(false);
      tell({ tone: 'done', text: done });
    },
    onError: (error) => {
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
      tell({
        tone: 'warning',
        text: code ? t(refusedKeys('undo', code), { code }) : t('catalogue.undo.noAnswer'),
      });
    },
    onSettled: () => void client.invalidateQueries({ queryKey: CATALOGUE_KEY }),
  });
  const question: UndoQuestion<T> = {
    open,
    about: asked?.about ?? null,
    busy: undo.isPending,
    problem,
    onClose: () => setOpen(false),
    onConfirm: (reason) => {
      if (!asked) return;
      setProblem(undefined);
      undo.mutate({ id: asked.change, reason });
    },
  };
  return {
    question,
    ask: (about: T, change: string) => {
      setAsked({ about, change });
      setProblem(undefined);
      tell(null);
      setOpen(true);
    },
  };
}
