// The banner of a support sign-in (docs/ARCHITECTURE.md section 11): while `me.get` reports
// `support`, every page of the workspace says that a staff member is using it as this user and
// until when, with a button that ends the session at once.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button } from '@erp/ui';
import { signOut } from '../api';

export interface SupportData {
  staffId: string;
  expiresAt: string;
}

/** The hour and minute the session ends, in the reader's language. */
function timeOf(iso: string, language: string): string {
  try {
    return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(
      new Date(iso),
    );
  } catch {
    return new Date(iso).toISOString().slice(11, 16);
  }
}

export function SupportBanner({
  support,
  userName,
  onEnded,
}: {
  support: SupportData;
  userName: string;
  onEnded: () => void;
}) {
  const { t, i18n } = useTranslation('shell');
  return (
    <Alert data-slot="support-banner" className="mb-4">
      <AlertTitle>{t('support.title')}</AlertTitle>
      <AlertDescription>
        <p>
          {t('support.text', {
            name: userName,
            time: timeOf(support.expiresAt, i18n.language || 'en'),
          })}
        </p>
        <div className="mt-2 flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await signOut();
              onEnded();
            }}
          >
            {t('support.end')}
          </Button>
        </div>
      </AlertDescription>
    </Alert>
  );
}
