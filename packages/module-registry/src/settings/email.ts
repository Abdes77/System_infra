// The two addresses of a workspace's mail (`tenant.email_settings`), bound to the module's own two
// procedures (design part 60, 4.6). What else `emailSettings.get` answers (the pause, the counts of
// messages) is no setting: it is neither shown here nor sent back.
import { defineBoundModule, defineSetting, f } from '@erp/settings-registry';

const MODULE = 'email';

interface Answer {
  readonly replyTo: string | null;
  readonly alertEmail: string | null;
  readonly version: number;
}

/** No address is an empty text in the form, as on the module's page, and null in the procedures. */
const shown = (address: string | null): string => address ?? '';
const sent = (typed: unknown): unknown =>
  typeof typed === 'string' && typed.trim() === '' ? null : typed;

const address = (key: string, labelKey: string, helpKey: string) =>
  defineSetting({
    module: MODULE,
    key,
    // Not the format `email`: it is narrower than the server's rule and writes in small letters.
    field: f.text({ maxLength: 254 }),
    default: '',
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey,
    helpKey,
  });

export const emailSettings = defineBoundModule(
  MODULE,
  {
    page: '/settings/email',
    read: {
      procedure: 'emailSettings.get',
      pick(answer) {
        const { replyTo, alertEmail, version } = answer as Answer;
        return { values: { reply_to: shown(replyTo), alert_email: shown(alertEmail) }, version };
      },
    },
    write: {
      procedure: 'emailSettings.set',
      input: (values, version) => ({
        replyTo: sent(values.reply_to),
        alertEmail: sent(values.alert_email),
        expectedVersion: version,
      }),
      paths: { reply_to: 'replyTo', alert_email: 'alertEmail' },
    },
  },
  [
    address('reply_to', 'email:settings.replyTo', 'email:settings.replyToHelp'),
    address('alert_email', 'email:settings.alertEmail', 'email:settings.alertEmailHelp'),
  ],
);
