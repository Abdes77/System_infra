// The email that tells a tenant's admins that staff exported the workspace's data. It names the workspace, the
// time and where to read more; never the file, a link to it or the staff member.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { utcText } from './staff-access.tsx';
import { emailText } from './text.ts';

export interface TenantExportedEmailProps {
  /** The workspace's name. */
  tenant: string;
  exportedAt: Date;
  /** Whether the workspace has the page of its audit log. */
  auditLog: boolean;
  lang?: string;
}

const values = ({ tenant, exportedAt }: TenantExportedEmailProps) => ({
  tenant,
  time: utcText(exportedAt),
});

export function TenantExportedEmail(props: TenantExportedEmailProps) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  const t = (key: string) => emailText(`tenantExported.${key}`, lang, v);
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      {props.auditLog ? <Text style={textStyle}>{t('log')}</Text> : null}
      <Text style={textStyle}>{t('unexpected')}</Text>
      <Text style={mutedStyle}>{t('note')}</Text>
    </EmailLayout>
  );
}

export const tenantExportedSubject = (props: TenantExportedEmailProps): string =>
  emailText('tenantExported.subject', props.lang ?? 'en', values(props));
