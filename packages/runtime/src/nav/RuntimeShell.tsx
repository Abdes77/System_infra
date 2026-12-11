// The app's shell with the sidebar drawn from the resolved navigation of `AppRuntime`. A click on
// a page link stays in the app: it goes through the runtime's `navigate` instead of loading the
// document again. Which clicks stay in the app is the rule of `inAppHref` (`@erp/ui`); of those the
// runtime opens only its own `/p/…` addresses.
import { useTranslation } from '@erp/i18n';
import { AppShell, type AppShellProps, inAppHref } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import type { MouseEvent, SyntheticEvent } from 'react';
import { useRuntime } from '../render/context.tsx';
import { pageIdOf } from '../render/location.ts';
import { prefetchPage } from './prefetch.ts';
import { toNavItems } from './toNav.ts';

export type RuntimeShellProps = Omit<AppShellProps, 'nav' | 'onNavigate'> & {
  /** The label of the sidebar group of the navigation (already translated). */
  navLabel?: string;
};

const isPagePath = (path: string) => path.startsWith('/p/');

/** A click on a `/p/…` link in the content area that stays in the app goes through `navigate`. */
function followInApp(event: MouseEvent<HTMLElement>, navigate: (href: string) => void): void {
  const path = inAppHref(event);
  if (path === null || !isPagePath(path)) return;
  event.preventDefault();
  navigate(path);
}

/** The `/p/…` address of the link an event is on, if it is on one. */
function pageLinkOf(event: SyntheticEvent<HTMLElement>): string | null {
  const href = (event.target as Element | null)?.closest?.('a[href]')?.getAttribute('href');
  return href?.startsWith('/p/') ? href : null;
}

export function RuntimeShell({ navLabel, lang, ...props }: RuntimeShellProps) {
  const rt = useRuntime('RuntimeShell');
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = lang ?? i18n.language;
  // The sidebar's own handler: a page path opens in the app; any other path the browser loads, as
  // the plain link would have (the sidebar holds only page paths).
  const openInApp = (path: string) => {
    if (isPagePath(path)) rt.navigate(path);
    else window.location.assign(path);
  };
  const nav = [
    {
      key: 'main',
      ...(navLabel ? { label: navLabel } : {}),
      items: toNavItems(rt.config.navigation, language, pageIdOf(rt.location.pathname)),
    },
  ];
  return (
    // A pointer resting on a page link, or focus reaching it, warms the page it leads to.
    // biome-ignore lint/a11y/noStaticElementInteractions: only catches clicks on the links inside
    // biome-ignore lint/a11y/useKeyWithClickEvents: links keep their own keyboard behaviour
    <div
      className="contents"
      onClick={(event) => followInApp(event, rt.navigate)}
      onPointerOver={(event) => {
        const href = pageLinkOf(event);
        if (href) prefetchPage(rt, queryClient, href);
      }}
      onFocus={(event) => {
        const href = pageLinkOf(event);
        if (href) prefetchPage(rt, queryClient, href);
      }}
    >
      <AppShell {...props} lang={language} nav={nav} onNavigate={openInApp} />
    </div>
  );
}
