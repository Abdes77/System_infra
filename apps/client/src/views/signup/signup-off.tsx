// What the signup pages say where people cannot make a workspace themselves, instead of what they
// would fill in or wait for.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { Link } from '@tanstack/react-router';
import type { RefObject } from 'react';
import { showSwitch } from '../show-switch';
import { issuesOf } from './rules';

/** True for the server's answer that signing up is switched off. */
export const saysSignupOff = (error: unknown): boolean =>
  issuesOf(error)[0]?.code === 'self_signup_off';

export function SignupOff({ textRef }: { textRef?: RefObject<HTMLParagraphElement | null> }) {
  const { t } = useTranslation(['billing', 'auth']);
  return (
    <div className="flex flex-col gap-4">
      <p ref={textRef} tabIndex={-1} role="alert" className="rounded-sm text-sm">
        {t('billing:signup.selfSignupOff')}
      </p>
      <Button asChild className="max-md:h-11">
        <Link to="/login">{t('auth:signIn')}</Link>
      </Button>
      <LanguageSwitch appEnv={showSwitch} />
    </div>
  );
}
