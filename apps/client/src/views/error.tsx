import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import { signOut } from '../api';

/** What shows when a route cannot be opened for a reason other than "not signed in". */
export function ErrorView() {
  const { t } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  return (
    <section role="alert" className="flex min-h-svh flex-col items-center justify-center gap-4">
      <h1 className="text-xl font-semibold">{t('shell:error')}</h1>
      <Button
        variant="outline"
        onClick={async () => {
          await signOut();
          await router.navigate({ to: '/login' });
        }}
      >
        {t('auth:signOut')}
      </Button>
    </section>
  );
}
