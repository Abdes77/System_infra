// `/outputs`, "My files" (SPEC QU10.6): the files the signed-in person asked for. Every member may
// open it; the server answers their own files only. The route loads this file lazily. Only this
// file stands in `screens/`, where every file is an address.
import { useTranslation } from '@erp/i18n';
import type { QueryClient } from '@tanstack/react-query';
import { filesQuery } from '../outputs/Files';
import type { PageMe } from '../page-chunk';

export { Files as default } from '../outputs/Files';

/** Who the address is for: every member of the workspace. */
export const access = 'member';

/** The loading text of the page while its data is slow. */
export function Pending() {
  const { t } = useTranslation('print');
  return <p className="text-sm text-muted-foreground">{t('files.loading')}</p>;
}

/** The route's data loader: the first page of the person's files, read anew on every visit. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  await client.prefetchInfiniteQuery({ ...filesQuery(me.user.id), staleTime: 0 });
}
