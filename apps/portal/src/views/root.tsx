// The outermost view: the company's look and title, what is said about the whole page (toasts, the
// line for a new build, the quiet line), and the page, or why there is none (QU23.4 to QU23.6).
import { appliedDesign, DEFAULT_DESIGN_PACK_KEY, designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import {
  type AppliedDesign,
  directionOf,
  ThemeProvider,
  Toaster,
  type ToasterProps,
  toast,
  useIsMobile,
} from '@erp/ui';
import { Outlet } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { type Bootstrap, onAppEvent, type RefusalKind } from '../api';
import { emptyAll } from '../empty';
import { portalTitle } from '../head';
import { askPortalAgain, openPortal, portalGone, usePortalState } from '../portal';
import { RefreshLine } from '../refresh';
import { SlowLine } from '../slow';
import { Unavailable } from './unavailable';

export { onEmpty } from '../empty';

/** Under a notch, with the distance sonner keeps from the edge of a narrow window. */
const BELOW_NOTCH = { top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' };

/**
 * Where toasts sit, as in the member app: the bottom end corner (sonner names physical corners, so
 * it follows the language), and the top on a phone, where buttons are at the lower edge.
 */
function toastPlacement(
  lang: string,
  phone: boolean,
): Pick<ToasterProps, 'position' | 'offset' | 'mobileOffset' | 'dir'> {
  const dir = directionOf(lang);
  return phone
    ? { dir, position: 'top-center', offset: BELOW_NOTCH, mobileOffset: BELOW_NOTCH }
    : { dir, position: dir === 'rtl' ? 'bottom-left' : 'bottom-right' };
}

/** The company's pack in its fixed mode, else in the pack's own; without one the stylesheet's. */
function designOf(portal: Bootstrap | null): AppliedDesign | undefined {
  const pack = designPack(portal?.design ?? DEFAULT_DESIGN_PACK_KEY);
  return pack && appliedDesign(pack, portal?.mode ?? undefined);
}

/** The text of each refusal. */
const REFUSED: Readonly<Record<RefusalKind, string>> = {
  busy: 'limits:rate.write',
  readOnly: 'portal:refused.readOnly',
  full: 'portal:refused.full',
  unavailable: 'common:serviceUnavailable',
};

/** Nothing for a moment, so that a quick start does not flash; then that the page is loading. */
export function Waiting() {
  const { t } = useTranslation('common');
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="flex min-h-svh items-center justify-center p-6">
      <p role="status" className="text-muted-foreground">
        {shown ? t('loading') : null}
      </p>
    </main>
  );
}

export function Root() {
  const { t, i18n } = useTranslation(['portal', 'common', 'limits']);
  const phone = useIsMobile();
  const { phase, portal, asking } = usePortalState();
  const design = useMemo(() => designOf(portal), [portal]);

  useEffect(openPortal, []);

  // The page goes first, then what was read for it: nothing that is emptied asks again.
  useEffect(
    () =>
      onAppEvent('gone', () => {
        portalGone();
        emptyAll();
      }),
    [],
  );

  // One toast for each kind of refusal, however many calls are refused at once (the fixed id makes
  // the next one replace it).
  useEffect(
    () => onAppEvent('refused', (kind) => toast.error(t(REFUSED[kind]), { id: `refused-${kind}` })),
    [t],
  );

  const missing = phase === 'waiting' || phase === 'open' ? null : phase;
  const title = portal
    ? portalTitle(portal, i18n.language)
    : missing && t(`unavailable.${missing}.title`);
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);

  return (
    <ThemeProvider
      {...(portal ? { colors: portal.colors } : {})}
      {...(design ? { design } : {})}
      lang={i18n.language}
    >
      <RefreshLine />
      <Toaster {...toastPlacement(i18n.language, phone)} />
      {phase === 'open' ? <Outlet /> : null}
      {phase === 'waiting' ? <Waiting /> : null}
      {missing ? (
        <Unavailable
          why={missing}
          {...(missing === 'unreachable' ? { onRetry: askPortalAgain, busy: asking } : {})}
        />
      ) : null}
      <SlowLine />
    </ThemeProvider>
  );
}
