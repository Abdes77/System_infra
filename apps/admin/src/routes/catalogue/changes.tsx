// The part "Changes" of `/catalogue`: reads the changes that hold for every customer and undoes one
// (`finder.changes.list/undo`). `changes-view.tsx` draws. Who may undo is the server's word, `canUndo`.
import type { FinderChangeEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useStaffName } from '../alerts/queries';
import { ChangesView } from './changes-view';
import type { ToldMessage } from './parts';
import { changesQuery, rowsOf } from './queries';
import { useUndo } from './undo';

export function Changes({
  kinds,
  kind,
  onKind,
}: {
  kinds: readonly string[];
  kind: string | null;
  onKind: (kind: string | null) => void;
}) {
  const { t } = useTranslation('admin');
  const list = useInfiniteQuery(changesQuery(kind));
  const changes = rowsOf(list.data?.pages.flatMap((page) => page.changes) ?? []);
  const staffName = useStaffName(changes.map((change) => change.by));
  const [told, setTold] = useState<ToldMessage | null>(null);
  const undo = useUndo<FinderChangeEntry>(t('catalogue.undo.done'), setTold);
  return (
    <ChangesView
      kinds={kinds}
      kind={kind}
      onKind={onKind}
      list={{
        data: list.data
          ? changes.map((change) => ({ change, by: staffName(change.by) }))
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
      onAsk={(change) => undo.ask(change, change.id)}
      question={undo.question}
    />
  );
}
