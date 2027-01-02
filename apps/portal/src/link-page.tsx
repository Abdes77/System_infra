// `/l`: the page behind a public link (QU23.20, QU23.22), without a sign-in: the company's logo and
// title, how long the link opens, and the one page it leads to; or why there is nothing to see. The
// address stays `/l`: which page and record it is, only the page itself knows. A lazy entry, for it
// holds the page runtime.
import { useTranslation } from '@erp/i18n';
import { AppRuntime, PageView, pageHref, pageIdOf } from '@erp/runtime';
import { useCallback, useEffect, useState } from 'react';
import { PortalHead } from './head';
import {
  type LinkRefusal,
  type OpenLink,
  startLink,
  tryLinkAgain,
  useLinkState,
} from './link-session';
import { registry } from './registry';
import { Waiting } from './views/root';
import { Notice, Unavailable } from './views/unavailable';

/** An instant with its time, in the reader's zone. */
const momentOf = (iso: string, lang: string): string =>
  new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export function LinkPage() {
  const { t } = useTranslation('portal');
  const state = useLinkState();
  useEffect(startLink, []);
  switch (state.at) {
    case 'loading':
      return <Waiting />;
    case 'none':
      return <Notice title={t('link.missing.title')} text={t('link.missing.text')} />;
    case 'open':
      return <Opened key={state.number} open={state} />;
    default:
      return <Refused {...state} />;
  }
}

interface RefusedProps {
  why: LinkRefusal;
  asking: boolean;
  end: string | null;
}

function Refused({ why, asking, end }: RefusedProps) {
  const { t, i18n } = useTranslation('portal');
  const retry = { onRetry: tryLinkAgain, busy: asking };
  switch (why) {
    case 'ended': {
      const date = end ? momentOf(end, i18n.language) : '';
      return <Notice title={t('link.ended.title', { date })} text={t('link.ended.text')} />;
    }
    case 'closed':
      return <Notice title={t('link.closed.title')} text={t('link.closed.text')} {...retry} />;
    case 'busy':
      return <Notice title={t('link.busy.title')} text={t('link.busy.text')} {...retry} />;
    default:
      return <Unavailable why={why} {...retry} />;
  }
}

/** Whether `href` is the page `pageId` of this portal, with whatever parameters. */
function leadsTo(href: string, pageId: string): boolean {
  const { origin } = window.location;
  try {
    const url = new URL(href, origin);
    return url.origin === origin && pageIdOf(url.pathname) === pageId;
  } catch {
    return false;
  }
}

function Opened({ open: { link, config, api, queries } }: { open: OpenLink }) {
  const { t, i18n } = useTranslation('portal');
  const { pageId } = link;
  // The runtime's address, held here and never in the browser's.
  const [location, setLocation] = useState(() =>
    pageHref(pageId, { [link.paramName]: link.recordId }),
  );
  const navigate = useCallback(
    (href: string) => {
      if (leadsTo(href, pageId)) setLocation(href);
    },
    [pageId],
  );
  return (
    <div className="mx-auto flex min-h-svh w-full max-w-6xl flex-col gap-8 px-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] pt-[max(1.5rem,env(safe-area-inset-top,0px))] pb-[max(2rem,env(safe-area-inset-bottom,0px))]">
      <header className="flex flex-col items-center gap-2">
        <PortalHead />
        <p data-slot="link-until" className="text-center text-sm text-muted-foreground">
          {t('link.until', { date: momentOf(link.expiresAt, i18n.language) })}
        </p>
      </header>
      <main className="min-w-0 flex-1">
        <AppRuntime
          config={config}
          registry={registry}
          api={api}
          location={location}
          navigate={navigate}
          queryClient={queries}
        >
          {/* The page's own title, also for a record: a link leads to one page and has no way back. */}
          <PageView ownTitle />
        </AppRuntime>
      </main>
    </div>
  );
}
