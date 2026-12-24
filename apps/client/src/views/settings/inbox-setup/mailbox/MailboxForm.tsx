// The drawer of a mailbox: added new, or edited. The passwords live in the form's own state and
// are gone with it; the mutation that carries them leaves the cache at once (`SECRET_MUTATION`).
// The address is fixed once the channel exists. A changed server needs its password again.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { api, queryClient } from '../../../../api';
import { SECRET_MUTATION } from '../../connections';
import { channelsQuery } from '../channel-actions';
import type { ChannelFormProps } from '../kinds';
import { useConflict } from '../parts/conflict';
import { answerLost, refusalAt } from '../parts/error-text';
import { Field, type FieldControl } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { AS_LOADED, refreshInbox } from '../parts/queries';
import { isReadOnly } from '../parts/read-only';
import { SecretField } from '../parts/secret-field';
import { useSend } from '../parts/use-send';
import {
  createInput,
  hostChanged,
  IMAP_PORT,
  isChanged,
  type MailboxValues,
  needsNewProof,
  type Protocol,
  SECRET_OF,
  SMTP_PORTS,
  updateInput,
  valuesOf,
} from './mailbox-form';
import { VerifyState } from './VerifyState';

const INPUT = 'max-md:h-11';
const SELECT =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 max-md:h-11 md:text-sm';

/** The paths whose refusals stand at an input of this form. */
const PATHS = [
  'name',
  'settings.fromName',
  'settings.imap.host',
  'settings.imap.port',
  'settings.imap.username',
  'settings.smtp.host',
  'settings.smtp.port',
  'settings.smtp.username',
  'secrets.imapPassword',
  'secrets.smtpPassword',
];

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
      <legend className="mb-2 p-0 text-[13px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

export function MailboxForm({ channel, me, returnFocus, onClose }: ChannelFormProps) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const offId = useId();
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  // The channel as it was read for this form: what a save names and starts from. It moves only
  // when a conflict had it read again, so another's change is never replaced unseen.
  const [base, setBase] = useState(channel);
  const current = channels.data?.items.find((c) => c.id === channel?.id) ?? base;
  const [values, setValues] = useState(() => valuesOf(channel));
  // The servers that were others than the stored ones when the form was last sent.
  const [sentMoved, setSentMoved] = useState<Partial<Record<Protocol, boolean>>>({});
  const set = (key: keyof MailboxValues) => (value: string) =>
    setValues((all) => ({ ...all, [key]: value }));

  const saving = useSend({
    ...SECRET_MUTATION,
    mutationFn: (typed: MailboxValues) =>
      base === undefined
        ? api.inbox.channels.create(createInput(typed))
        : api.inbox.channels.update(updateInput(base, typed)),
    onSettled: () => refreshInbox(runtime),
  });
  const conflict = useConflict(saving.error, async () => {
    const read = await channels.refetch({ throwOnError: true });
    const fresh = read.data?.items.find((c) => c.id === channel?.id);
    if (fresh) setBase(fresh);
  });
  const at = (path: string) => refusalAt(saving.error, path);
  const readOnly = isReadOnly(me);
  const shown = new Set(base === undefined ? [...PATHS, 'externalId'] : PATHS);

  const input = (
    key: keyof MailboxValues,
    label: string,
    path: string,
    options: { required?: boolean; type?: string; help?: string; max?: number } = {},
  ) => (
    <Field label={label} required={options.required} help={options.help} refusal={at(path)}>
      {(control: FieldControl) => (
        <Input
          {...control}
          data-field={key}
          type={options.type ?? 'text'}
          dir={key === 'name' || key === 'fromName' ? 'auto' : 'ltr'}
          autoComplete="off"
          spellCheck={false}
          maxLength={options.max}
          readOnly={readOnly}
          className={INPUT}
          value={values[key]}
          onChange={(event) => set(key)(event.target.value)}
        />
      )}
    </Field>
  );

  const host = (side: Protocol, label: string) => {
    const key = side === 'imap' ? 'imapHost' : 'smtpHost';
    return (
      <Field label={label} required refusal={at(`settings.${side}.host`)}>
        {(control) => (
          <Input
            {...control}
            data-field={key}
            dir="ltr"
            autoComplete="off"
            spellCheck={false}
            readOnly={readOnly}
            className={INPUT}
            value={values[key]}
            onChange={(event) => {
              const next = { ...values, [key]: event.target.value };
              // Put back to the stored server: what was typed for the other one is dropped.
              if (base && hostChanged(values, base, side) && !hostChanged(next, base, side)) {
                next[SECRET_OF[side]] = '';
              }
              setValues(next);
            }}
          />
        )}
      </Field>
    );
  };

  const password = (side: Protocol) => {
    const name = SECRET_OF[side];
    const moved = base !== undefined && hostChanged(values, base, side);
    const secretNames = base === undefined || moved ? [] : base.secretNames;
    const refusal = at(`secrets.${name}`);
    // "Needed again" is over once the server is the stored one again. Refused without a change of
    // the server that this form knows of, it stands: else the refusal would show nowhere.
    const over = refusal?.code === 'secret_required' && sentMoved[side] === true && !moved;
    return (
      <SecretField
        key={moved ? `${name}-moved` : name}
        name={name}
        label={t(`mailbox.${name}`)}
        secretNames={secretNames}
        value={values[name]}
        onChange={set(name)}
        help={moved ? t('mailbox.passwordAgain') : undefined}
        required={base === undefined || moved}
        refusal={over ? undefined : refusal}
      />
    );
  };

  return (
    <FormDrawer
      title={base === undefined ? t('mailbox.addTitle') : t('mailbox.editTitle')}
      description={t('mailbox.description')}
      submitLabel={base === undefined ? t('mailbox.add') : t('mailbox.save')}
      working={saving.working}
      readOnly={readOnly}
      error={saving.error}
      shown={shown}
      conflict={conflict}
      returnFocus={returnFocus}
      onClose={onClose}
      onSubmit={() => {
        if (base !== undefined) {
          // Nothing changed: nothing is sent, and the form closes as after a save. Not after a lost
          // answer: that save may have been stored, and `base` does not know.
          if (!isChanged(values, base) && !answerLost(saving.error)) {
            onClose();
            return;
          }
          setSentMoved({
            imap: hostChanged(values, base, 'imap'),
            smtp: hostChanged(values, base, 'smtp'),
          });
        }
        saving.send(values, onClose);
      }}
    >
      {current === undefined ? null : (
        <>
          <VerifyState channel={current} offBecause={readOnly ? offId : undefined} />
          {readOnly ? (
            <span id={offId} className="sr-only">
              {t('readOnly')}
            </span>
          ) : null}
        </>
      )}
      {input('name', t('mailbox.name'), 'name', { required: true })}
      {base === undefined ? (
        input('address', t('mailbox.address'), 'externalId', { required: true, type: 'email' })
      ) : (
        <div data-slot="fixed-address" className="flex flex-col gap-1.5">
          <p className="m-0 text-sm font-semibold">{t('mailbox.address')}</p>
          <p dir="ltr" className="m-0 self-start text-sm break-all">
            {base.externalId}
          </p>
          <p className="m-0 text-[13px] text-muted-foreground">{t('mailbox.addressFixed')}</p>
        </div>
      )}
      {input('fromName', t('mailbox.fromName'), 'settings.fromName', {
        help: t('mailbox.fromNameHelp'),
        max: 200,
      })}
      <Group title={t('mailbox.receiving')}>
        {host('imap', t('mailbox.imapHost'))}
        <Field
          label={t('mailbox.imapPort')}
          help={t('mailbox.imapPortHelp')}
          refusal={at('settings.imap.port')}
        >
          {(control) => (
            <Input {...control} readOnly dir="ltr" className={INPUT} value={String(IMAP_PORT)} />
          )}
        </Field>
        {input('imapUser', t('mailbox.imapUser'), 'settings.imap.username', { required: true })}
        {/* Beside what causes it, so that it is seen before "Save". */}
        {base !== undefined && needsNewProof(values, base, (current ?? base).status) ? (
          <Alert data-slot="new-proof">
            <AlertDescription>{t('mailbox.newProof')}</AlertDescription>
          </Alert>
        ) : null}
        {password('imap')}
      </Group>
      <Group title={t('mailbox.sending')}>
        {host('smtp', t('mailbox.smtpHost'))}
        <Field label={t('mailbox.smtpPort')} required refusal={at('settings.smtp.port')}>
          {(control) => (
            <select
              {...control}
              data-field="smtpPort"
              className={SELECT}
              value={values.smtpPort}
              aria-disabled={readOnly || undefined}
              onChange={(event) => {
                if (!readOnly) set('smtpPort')(event.target.value);
              }}
            >
              {SMTP_PORTS.map((port) => (
                <option key={port} value={port}>
                  {t(`mailbox.port.p${port}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {input('smtpUser', t('mailbox.smtpUser'), 'settings.smtp.username', { required: true })}
        {password('smtp')}
      </Group>
    </FormDrawer>
  );
}
