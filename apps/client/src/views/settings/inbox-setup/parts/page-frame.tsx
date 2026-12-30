// The frame of a setup page: that of the settings pages (`settings/parts/PageFrame.tsx`) with the
// label of its `entry` as the title. Before it stands who may open the page, under it the way to
// the other pages. Its content is drawn, and so asks for data, only for a member the page lets in;
// everyone else gets the not-found page.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { meQuery, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { NotFound } from '../../../not-found';
import { PageFrame as Frame } from '../../parts/PageFrame';
import type { SetupPageProps } from '../routes';
import { mayOpen } from './access';
import { PageLinks } from './page-links';

export function PageFrame({
  entry,
  pages,
  intro,
  children,
}: SetupPageProps & {
  intro: string;
  children: (me: PageMe) => ReactNode;
}) {
  const { t } = useTranslation('channels');
  // From the app's client, where the sign-in check put it; the page runtime has one of its own.
  const { data: me } = useQuery(meQuery(), queryClient);
  if (!me) return null;
  if (!mayOpen(me, entry)) return <NotFound />;
  return (
    <Frame title={t(entry.labelKey)} help={intro} titleSlot="setup-title">
      <div className="flex flex-col gap-6">
        <PageLinks me={me} entry={entry} pages={pages} />
        {children(me)}
      </div>
    </Frame>
  );
}
