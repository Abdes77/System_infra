// The part "Removed businesses" of `/catalogue`: reads the list, takes a business out and puts one
// back (`finder.removals.list/add`, `finder.changes.undo`). `removals-view.tsx` draws. What is said
// after taking one out follows the server's `inUse` alone.
import type { FinderRemovalEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api';
import { useMay } from '../../views/page-parts';
import { useStaffName } from '../alerts/queries';
import type { ToldMessage } from './parts';
import { CATALOGUE_KEY, refusalsOf, removalsQuery, rowsOf } from './queries';
import {
  checkRemoval,
  doneKeys,
  NOTHING_TYPED,
  type RemovalErrors,
  type RemovalInput,
  type RemovalValues,
} from './removal-check';
import { RemovalsView } from './removals-view';
import { useUndo } from './undo';

const FIELDS = ['placeId', 'source', 'recordId', 'position', 'reason'] as const;

export function Removals({
  adding,
  onAdd,
  onClose,
}: {
  /** The drawer "Take a business out" is open; the page's main button opens it too. */
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const mayManage = useMay('advertising.manage');
  const list = useInfiniteQuery(removalsQuery());
  const removals = rowsOf(list.data?.pages.flatMap((page) => page.removals) ?? []);
  const staffName = useStaffName(removals.map((removal) => removal.by));
  const [told, setTold] = useState<ToldMessage | null>(null);
  const undo = useUndo<FinderRemovalEntry>(t('catalogue.removals.putBackDone'), setTold);

  // ---------- the form ----------
  const [values, setValues] = useState<RemovalValues>(NOTHING_TYPED);
  const [errors, setErrors] = useState<RemovalErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [about, setAbout] = useState<RemovalInput | null>(null);
  const [asking, setAsking] = useState(false);
  const [wasAdding, setWasAdding] = useState(false);
  if (adding !== wasAdding) {
    setWasAdding(adding);
    // Emptied at the opening, not at the closing: the closing drawer is still on screen.
    if (adding) {
      setValues(NOTHING_TYPED);
      setErrors({});
      setProblem(null);
      setAsking(false);
      setTold(null);
    }
  }

  const add = useMutation({
    mutationFn: (input: RemovalInput) => api.finder.removals.add(input),
    onSuccess: ({ inUse }, input) => {
      setAsking(false);
      onClose();
      setTold({
        tone: inUse === false ? 'warning' : 'done',
        text: doneKeys(input, inUse)
          .map((key) => t(`catalogue.add.done.${key}`))
          .join(' '),
      });
    },
    onError: (error) => {
      setAsking(false);
      const refusals = refusalsOf(error);
      if (refusals === null) {
        setProblem(t('catalogue.add.noAnswer'));
        return;
      }
      const refused: RemovalErrors = {};
      for (const { field, code } of refusals) {
        const known = FIELDS.find((one) => one === field);
        if (known) refused[known] ??= code;
      }
      setErrors(refused);
      const code = refusals.find(({ field }) => !FIELDS.some((one) => one === field))?.code;
      setProblem(
        code
          ? t([`catalogue.add.refused.${code}`, 'catalogue.refused'], { code })
          : t('pageParts.issue.check'),
      );
    },
    onSettled: () => void client.invalidateQueries({ queryKey: CATALOGUE_KEY }),
  });

  const submit = () => {
    // While it fades out the drawer still takes a click on Save.
    if (!adding || asking || add.isPending) return;
    const checked = checkRemoval(values);
    if ('errors' in checked) {
      setErrors(checked.errors);
      setProblem(t('pageParts.issue.check'));
      return;
    }
    setErrors({});
    setProblem(null);
    setAbout(checked.input);
    setAsking(true);
  };

  return (
    <RemovalsView
      list={{
        data: list.data
          ? removals.map((removal) => ({ removal, by: staffName(removal.by) }))
          : undefined,
        error: list.error,
        isError: list.isError,
        refetch: list.refetch,
        // A page that could not be added is said at its button.
        staleSince: list.isRefetchError ? list.dataUpdatedAt : null,
      }}
      more={
        list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null
      }
      told={told}
      question={undo.question}
      manage={
        mayManage
          ? {
              onAdd,
              onPutBack: undo.ask,
              form: {
                open: adding,
                values,
                errors,
                onChange: (field, text) => {
                  setValues((now) => ({ ...now, [field]: text }));
                  setErrors((now) => withoutErrorsOf(field, now));
                  setProblem(null);
                },
                problem,
                dirty: JSON.stringify(values) !== JSON.stringify(NOTHING_TYPED),
                onSubmit: submit,
                onClose,
                question: {
                  open: asking,
                  about,
                  busy: add.isPending,
                  onClose: () => setAsking(false),
                  onConfirm: () => {
                    if (about) add.mutate(about);
                  },
                },
              },
            }
          : null
      }
    />
  );
}

/** Fields that are judged together: what is typed into one can settle the refusal of another. */
const TOGETHER: readonly (readonly string[])[] = [
  ['placeId', 'source', 'recordId'],
  ['country', 'latitude', 'longitude', 'position'],
];

/** `errors` without that of the field, and without the "missing" ones of the fields beside it. */
function withoutErrorsOf(field: string, errors: RemovalErrors): RemovalErrors {
  const beside = TOGETHER.find((group) => group.includes(field)) ?? [];
  return Object.fromEntries(
    Object.entries(errors).filter(
      ([one, code]) =>
        one !== field &&
        !(
          beside.includes(one) &&
          (code === 'required' || code === 'half_position' || one === 'position')
        ),
    ),
  );
}
