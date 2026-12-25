// The frame of a setup page: who may open it, its title (the label of its `entry`),
// a sentence on what it is for, and the way to the other pages. Its content is drawn, and so asks
// for data, only for a member the page lets in; everyone else gets the not-found page.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { meQuery, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { NotFound } from '../../../not-found';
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
  const titleId = useId();
  // From the app's client, where the sign-in check put it; the page runtime has one of its own.
  const { data: me } = useQuery(meQuery(), queryClient);
  if (!me) return null;
  if (!mayOpen(me, entry)) return <NotFound />;
  return (
    // Its width never follows what stands in it: a wide table scrolls in its box and does not widen
    // the window.
    <section
      className="flex w-full max-w-6xl min-w-0 flex-col gap-6 [contain:inline-size]"
      aria-labelledby={titleId}
    >
      <div className="flex flex-col gap-0.5">
        <h1
          id={titleId}
          tabIndex={-1}
          data-slot="setup-title"
          className="m-0 text-[26px] leading-8 font-bold outline-none"
        >
          {t(entry.labelKey)}
        </h1>
        <p className="m-0 text-sm text-muted-foreground">{intro}</p>
      </div>
      <PageLinks me={me} entry={entry} pages={pages} />
      {children(me)}
    </section>
  );
}
