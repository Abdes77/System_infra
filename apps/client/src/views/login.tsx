// `/login`: the workspace's logo, name and colours, on the platform address the platform's own, and
// the sign-in form with what this address accepts. A chunk of its own.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AuthBrand, AuthLayout } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { brandingQuery } from '../api';
import { isAppHost } from '../host';
import { safeNext, toChallenge } from '../next-path';
import { useSigninOptions } from '../signin-options';
import { forgetSession } from './root';
import { showSwitch } from './show-switch';
import { SignInForm, UnderSignIn } from './sign-in-form';

export function LoginPage() {
  const { t } = useTranslation(['auth', 'common']);
  const router = useRouter();
  const next = safeNext(useSearch({ strict: false }).next);
  const branding = useQuery({ ...brandingQuery(), enabled: !isAppHost() });
  const { options, read } = useSigninOptions();

  async function goOn(): Promise<void> {
    forgetSession();
    // The router sends a session that still needs its second factor on to that page.
    if (next) router.history.replace(next);
    else await router.navigate({ to: '/' });
  }

  return (
    <AuthLayout
      logo={
        <AuthBrand
          name={branding.data?.name ?? t('common:brand')}
          logoUrl={branding.data?.logoUrl}
        />
      }
      title={<h1>{t('signIn')}</h1>}
      footer={<UnderSignIn options={options} />}
    >
      <SignInForm
        options={options}
        onSession={goOn}
        onChallenge={() => toChallenge(router.history, next)}
        onOutdated={read}
      />
      <LanguageSwitch appEnv={showSwitch} />
    </AuthLayout>
  );
}
