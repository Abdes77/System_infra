// Which app this page is: the customers' app (`client`), or an app of its own address that mounts
// this one (`workspace`, `mountClientApp` in app.tsx). Told once, before the first render.
import { useTranslation } from '@erp/i18n';
import { createElement } from 'react';

export type AppKind = 'client' | 'workspace';

let kind: AppKind = 'client';

export function setAppKind(next: AppKind): void {
  kind = next;
}

/**
 * Whether the sign-in page may link to the methods of the platform address. Such a link names the
 * address of this page as the workspace to come back to, and the platform knows no workspace by the
 * address of a `workspace` app.
 */
export const linksToPlatform = (): boolean => kind !== 'workspace';

/**
 * The line under the card of the sign-in form. In a `workspace` app it says that only the emailed code works
 * at this address, and where the other ways to sign in are; in the customers' app nothing.
 */
export function SignInNote() {
  const { t } = useTranslation('auth');
  if (kind !== 'workspace') return null;
  return createElement(
    'p',
    {
      'data-slot': 'sign-in-note',
      className: 'max-w-sm text-center text-sm text-muted-foreground',
    },
    t('workspaceSignIn'),
  );
}
