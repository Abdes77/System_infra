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
 * The line below the sign-in form. In a `workspace` app it says that only the emailed code works
 * at this address, and where the other ways to sign in are; in the customers' app nothing.
 */
export function SignInNote() {
  const { t } = useTranslation('auth');
  if (kind !== 'workspace') return null;
  return createElement(
    'p',
    { 'data-slot': 'sign-in-note', className: 'mt-4 text-sm text-muted-foreground' },
    t('workspaceSignIn'),
  );
}
