// The drawer of a test channel: added new, or edited. The signing secret is made here, sent with
// `SECRET_MUTATION` and shown once, after the server has stored it; it lives only in this form's
// state and is gone when the drawer closes. The label (the account name) is fixed once the channel
// exists. "New secret" replaces the stored one and leaves the rest of the edit form as typed.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import { SECRET_MUTATION } from '../../connections';
import { CopyButton } from '../../email/common';
import { channelsQuery } from '../channel-actions';
import type { Channel, ChannelFormProps } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { useConflict } from '../parts/conflict';
import { answerLost, refusalAt } from '../parts/error-text';
import { Field } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { AS_LOADED, refreshInbox } from '../parts/queries';
import { isReadOnly } from '../parts/read-only';
import { useSend } from '../parts/use-send';

/** The bytes of a signing secret. The server asks for at least 16 characters. */
const SECRET_BYTES = 32;

/** A new signing secret: random bytes as base64url. */
export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(SECRET_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

type Change =
  | { what: 'create'; input: Parameters<typeof api.inbox.channels.create>[0]; secret: string }
  | { what: 'save'; input: Parameters<typeof api.inbox.channels.update>[0] }
  | { what: 'secret'; input: Parameters<typeof api.inbox.channels.update>[0]; secret: string };

/** The secret just stored: the one time it can be read. It takes the focus. */
function NewSecret({ secret }: { secret: string }) {
  const { t } = useTranslation('channels');
  const labelId = useId();
  const box = useRef<HTMLDivElement>(null);
  // Not on the button that sent it: a second press there would close the drawer and lose it.
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <Alert ref={box} tabIndex={-1} aria-labelledby={labelId} data-slot="new-secret">
      <AlertDescription className="flex flex-col items-start gap-2 text-foreground">
        <p id={labelId} className="m-0 font-semibold">
          {t('test.form.secret')}
        </p>
        <code dir="ltr" data-slot="secret-value" className="text-sm break-all">
          {secret}
        </code>
        <CopyButton text={secret} label={t('test.form.copySecret')} />
        <p className="m-0">{t('test.form.secretOnce')}</p>
      </AlertDescription>
    </Alert>
  );
}

export function TestChannelForm({ channel, me, returnFocus, onClose }: ChannelFormProps) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const offId = useId();
  const waitId = useId();
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  // The channel as it was read for this form: what a save names. It moves only when this form
  // changed it or a conflict had it read again.
  const [base, setBase] = useState<Channel | undefined>(channel);
  const [name, setName] = useState(channel?.name ?? '');
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [sending, setSending] = useState<Change['what'] | null>(null);
  const adding = channel === undefined;
  const made = adding && secret !== null;

  const saving = useSend({
    ...SECRET_MUTATION,
    mutationFn: (change: Change) =>
      change.what === 'create'
        ? api.inbox.channels.create(change.input)
        : api.inbox.channels.update(change.input),
    onSettled: () => refreshInbox(runtime),
  });
  const conflict = useConflict(saving.error, async () => {
    const read = await channels.refetch({ throwOnError: true });
    const fresh = read.data?.items.find((c) => c.id === channel?.id);
    if (fresh) setBase(fresh);
  });
  // Until the current version is read, a new secret would only conflict again.
  const waits = conflict.state === 'reading' || conflict.state === 'failed';
  const readOnly = isReadOnly(me);
  const at = (path: string) => refusalAt(saving.error, path);
  // The label's refusals have words of their own: the same codes mean a mailbox elsewhere.
  const atLabel = at('externalId');

  const send = (change: Change) => {
    // One change at a time (`useSend` would ignore it, but the label of the one on its way stays).
    if (saving.working) return;
    setSending(change.what);
    saving.send(change, (stored) => {
      if (change.what === 'save') {
        onClose();
        return;
      }
      setBase(stored);
      setSecret(change.secret);
    });
  };

  const submit = () => {
    if (made) {
      onClose();
      return;
    }
    if (base === undefined) {
      const value = newSecret();
      send({
        what: 'create',
        secret: value,
        input: {
          kind: 'test',
          name: name.trim(),
          externalId: label.trim(),
          secrets: { secret: value },
        },
      });
      return;
    }
    // Nothing changed: nothing is sent, and the form closes as after a save. Not after a lost
    // answer: that save may have been stored, and `base` does not know.
    if (name.trim() === base.name && !answerLost(saving.error)) {
      onClose();
      return;
    }
    send({
      what: 'save',
      input: { id: base.id, expectedVersion: base.version, name: name.trim() },
    });
  };

  const renew = () => {
    if (base === undefined) return;
    const value = newSecret();
    send({
      what: 'secret',
      secret: value,
      input: { id: base.id, expectedVersion: base.version, secrets: { secret: value } },
    });
  };

  return (
    <FormDrawer
      title={adding ? t('test.form.addTitle') : t('test.form.editTitle')}
      description={t('test.form.description')}
      submitLabel={made ? t('test.form.done') : adding ? t('test.form.add') : t('test.form.save')}
      working={saving.working && sending !== 'secret'}
      busy={saving.working && sending === 'secret'}
      readOnly={readOnly}
      error={saving.error}
      shown={new Set(adding ? ['name', 'externalId'] : ['name'])}
      conflict={conflict}
      returnFocus={returnFocus}
      onClose={onClose}
      onSubmit={submit}
      withoutCancel={made}
    >
      {/* By its key: "Copied" said of one secret must not stand beside the next. */}
      {secret === null ? null : <NewSecret key={secret} secret={secret} />}
      {made ? null : (
        <>
          <Field label={t('test.form.name')} required refusal={at('name')}>
            {(control) => (
              <Input
                {...control}
                data-field="name"
                dir="auto"
                autoComplete="off"
                readOnly={readOnly}
                className="max-md:h-11"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          {base === undefined ? (
            <Field
              label={t('test.form.label')}
              help={t('test.form.labelHelp')}
              required
              refusal={atLabel && { ...atLabel, path: 'test.externalId' }}
            >
              {(control) => (
                <Input
                  {...control}
                  data-field="label"
                  dir="auto"
                  autoComplete="off"
                  spellCheck={false}
                  className="max-md:h-11"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                />
              )}
            </Field>
          ) : (
            <>
              <div data-slot="fixed-label" className="flex flex-col gap-1.5">
                <p className="m-0 text-sm font-semibold">{t('test.form.label')}</p>
                <p dir="auto" className="m-0 self-start text-sm break-all">
                  {base.externalId}
                </p>
                <p className="m-0 text-[13px] text-muted-foreground">{t('test.form.labelFixed')}</p>
              </div>
              <div className="flex flex-col items-start gap-1.5">
                <ActionButton
                  variant="outline"
                  data-slot="renew-secret"
                  working={saving.working}
                  workingLabel={sending === 'secret' ? t('test.form.renewing') : undefined}
                  offBecause={readOnly ? offId : waits ? waitId : undefined}
                  onClick={renew}
                >
                  {t('test.form.renew')}
                </ActionButton>
                <p className="m-0 text-[13px] text-muted-foreground">{t('test.form.renewHelp')}</p>
                {readOnly ? (
                  <span id={offId} className="sr-only">
                    {t('readOnly')}
                  </span>
                ) : null}
                {waits ? (
                  <span id={waitId} className="sr-only">
                    {t(`conflict.${conflict.state}`)}
                  </span>
                ) : null}
              </div>
            </>
          )}
        </>
      )}
    </FormDrawer>
  );
}
