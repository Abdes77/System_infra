// The app's shell with the menu of `menuOf`: the resolved navigation of `AppRuntime` and the
// entries of the modules the server answered (`me.shell`). A click on a page link stays in the app:
// it goes through the runtime's `navigate` instead of loading the document again. Which clicks stay
// in the app is the rule of `inAppHref` (`@erp/ui`); of those the runtime opens its own `/p/…`
// addresses and, from the menu, the addresses of the entries.
import type { MeShell } from '@erp/api-contract';
import { useTranslation } from '@erp/i18n';
import { AppShell, type AppShellProps, inAppHref } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import type { MouseEvent, SyntheticEvent } from 'react';
import { type OwnPageEntry, ownPageIdOf, withOwnPages } from '../personal/pages.ts';
import { usePersonal } from '../personal/usePersonal.ts';
import { useRuntime } from '../render/context.tsx';
import { pageIdOf } from '../render/location.ts';
import { menuOf } from './menu.ts';
import { prefetchPage } from './prefetch.ts';
import { useShellTexts } from './texts.ts';

export type RuntimeShellProps = Omit<AppShellProps, 'nav' | 'onNavigate' | 'waitingLabel'> & {
  /** `me.shell`. Without it the menu is the company's own. */
  shell?: MeShell;
  /** The label of the sidebar group of the navigation (already translated). */
  navLabel?: string;
  /**
   * The user's own pages without those they hid (`ownPagesOf`), put behind the menu (`withOwnPages`)
   * as long as the user's layer does not draw it; where it does, the pages are the layer's.
   */
  ownPages?: readonly OwnPageEntry[];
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

export function RuntimeShell({ shell, navLabel, ownPages, lang, ...props }: RuntimeShellProps) {
  const rt = useRuntime('RuntimeShell');
  const queryClient = useQueryClient();
  const { i18n } = useTranslation();
  const language = lang ?? i18n.language;
  const { t, ready } = useShellTexts(shell);
  // The menu's own handler: a page or an entry of the menu opens in the app; any other path the
  // browser loads, as the plain link would have.
  const { personalMenu } = usePersonal();
  const isOwn = (path: string) =>
    (personalMenu.pages ?? ownPages)?.some(({ id }) => id === ownPageIdOf(path));
  const openInApp = (path: string) => {
    if (isOwn(path)) return rt.navigate(path);
    if (isPagePath(path) || shell?.menu.some(({ to }) => to === path)) rt.navigate(path);
    else window.location.assign(path);
  };
  const { pathname } = rt.location;
  const nav = menuOf(rt.config.navigation, shell, {
    lang: language,
    t,
    ready,
    activePageId: pageIdOf(pathname),
    pathname,
    ...personalMenu,
  }).map((group) => (navLabel && group.key === 'main' ? { ...group, label: navLabel } : group));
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
      <AppShell
        {...props}
        lang={language}
        nav={personalMenu.pages ? nav : withOwnPages(nav, ownPages, pathname)}
        waitingLabel={t('shell:navigation.waiting')}
        onNavigate={openInApp}
      />
    </div>
  );
}
