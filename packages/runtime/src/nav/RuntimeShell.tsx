// The app's shell with the sidebar drawn from the resolved navigation of `AppRuntime`. A click on
// a page link stays in the app: it goes through the runtime's `navigate` instead of loading the
// document again.
import { useTranslation } from '@erp/i18n';
import { AppShell, type AppShellProps } from '@erp/ui';
import type { MouseEvent } from 'react';
import { useRuntime } from '../render/context.tsx';
import { pageIdOf } from '../render/location.ts';
import { toNavItems } from './toNav.ts';

export type RuntimeShellProps = Omit<AppShellProps, 'nav'> & {
  /** The label of the sidebar group of the navigation (already translated). */
  navLabel?: string;
};

function followInApp(event: MouseEvent<HTMLElement>, navigate: (href: string) => void): void {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest?.('a[href]');
  const href = anchor?.getAttribute('href');
  if (!href?.startsWith('/p/') || anchor?.getAttribute('target')) return;
  event.preventDefault();
  navigate(href);
}

export function RuntimeShell({ navLabel, lang, ...props }: RuntimeShellProps) {
  const rt = useRuntime('RuntimeShell');
  const { i18n } = useTranslation();
  const language = lang ?? i18n.language;
  const nav = [
    {
      key: 'main',
      ...(navLabel ? { label: navLabel } : {}),
      items: toNavItems(rt.config.navigation, language, pageIdOf(rt.location.pathname)),
    },
  ];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only catches clicks on the links inside
    // biome-ignore lint/a11y/useKeyWithClickEvents: links keep their own keyboard behaviour
    <div className="contents" onClick={(event) => followInApp(event, rt.navigate)}>
      <AppShell {...props} lang={language} nav={nav} />
    </div>
  );
}
