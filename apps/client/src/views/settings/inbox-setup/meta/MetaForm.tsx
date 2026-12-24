// The drawer of a WhatsApp, Messenger or Instagram channel. Adding saves a connection with the
// ids and the token, then the channel (`meta-flow.ts`); editing changes the channel's name. The
// token lives in the form's own state and is gone with it.
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import { SECRET_MUTATION } from '../../connections';
import { channelsQuery } from '../channel-actions';
import type { Channel, ChannelFormProps } from '../kinds';
import { useConflict } from '../parts/conflict';
import { answerLost, type Refusal, refusalsOf } from '../parts/error-text';
import { FailedCall } from '../parts/failed-call';
import { Field, type FieldControl } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { Loading } from '../parts/loading';
import { AS_LOADED, refreshInbox } from '../parts/queries';
import { Question } from '../parts/question';
import { isReadOnly } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import {
  ACCOUNT_OF,
  idFields,
  type MetaKind,
  type MetaValues,
  metaFlow,
  NO_VALUES,
  replacedIds,
  TOKEN_OF,
} from './meta-flow';
import { connectionsQuery, refreshConnected } from './meta-queries';

const INPUT = 'max-md:h-11';
const SELECT =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 max-md:h-11 md:text-sm';

/** The connection an existing channel uses knows its account ids; the list of connections not. */
function prefill(channels: readonly Channel[], connectionId: string) {
  const of = (kind: MetaKind) =>
    channels.find((c) => c.kind === kind && c.connectionId === connectionId)?.externalId;
  return { pageId: of('messenger'), instagramAccountId: of('instagram') };
}

function AddMeta({
  kind,
  me,
  returnFocus,
  onClose,
  onLeft,
}: ChannelFormProps & { kind: MetaKind }) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const readOnly = isReadOnly(me);
  const [values, setValues] = useState<MetaValues>(NO_VALUES);
  const set = (key: keyof MetaValues) => (value: string) =>
    setValues((all) => ({ ...all, [key]: value }));
  const [flow] = useState(() =>
    metaFlow(
      {
        create: (input) => api.connections.create(input),
        update: (input) => api.connections.update(input),
        remove: (input) => api.connections.remove(input),
        connections: () => api.connections.list(),
        channels: () => api.inbox.channels.list(),
        addChannel: (input) => api.inbox.channels.create(input),
      },
      newId,
    ),
  );

  // A WhatsApp number has a connection of its own; a Page's may serve Messenger and Instagram.
  const reuses = kind !== 'whatsapp';
  const connections = useQuery(
    { ...connectionsQuery(), enabled: reuses, retry: false },
    queryClient,
  );
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  const offered = (connections.data?.items ?? []).filter(
    (c) => c.connector === 'meta_messaging' && c.status === 'active',
  );

  const held = flow.held();
  const made = held?.made === true;
  // Judged by the list as it is now: a connection removed or switched off meanwhile is not chosen.
  const chosen = !made && offered.some((c) => c.id === values.chosen);
  // Adding Instagram sends the chosen connection's whole settings. An id one of its channels
  // stands for stays as it is: another one would cut that channel off.
  const inUse: Partial<ReturnType<typeof prefill>> =
    chosen && kind === 'instagram' ? prefill(channels.data?.items ?? [], values.chosen) : {};
  const typed: MetaValues = {
    ...values,
    chosen: chosen ? values.chosen : '',
    pageId: inUse.pageId ?? values.pageId,
    instagramAccountId: inUse.instagramAccountId ?? values.instagramAccountId,
  };

  const saving = useSend({
    ...SECRET_MUTATION,
    mutationFn: (sent: MetaValues) =>
      flow.submit(
        kind,
        sent,
        connections.data?.items.find((c) => c.id === sent.chosen),
      ),
    onSettled: () => refreshConnected(runtime),
  });

  // Asked before the ids of a chosen connection are replaced; the words follow what is chosen now.
  const [asking, setAsking] = useState(false);
  const replaced = replacedIds(kind, typed, inUse);
  if (asking && replaced.length === 0) setAsking(false);
  const send = () => {
    setAsking(false);
    saving.send(typed, onClose);
  };

  const close = () =>
    void flow.cancel().then(({ left }) => {
      if (left !== null) onLeft?.(left);
      onClose();
    });
  // Left without the drawer's buttons (the browser's Back): given up all the same.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      queueMicrotask(() => {
        if (!alive.current) void flow.cancel();
      });
    };
  }, [flow]);

  const refusals = saving.error ? refusalsOf(saving.error) : [];
  const shown = new Set(['name', `secrets.${TOKEN_OF[kind]}`]);
  if (chosen) shown.add('connectionId');

  /** The first refusal among these paths, with the words the form has for it. */
  const at = (...paths: (string | [path: string, words: string])[]): Refusal | undefined => {
    for (const entry of paths) {
      const [path, words] = typeof entry === 'string' ? [entry, entry] : entry;
      const found = refusals.find((r) => r.path === path);
      if (found) return { code: found.code, path: words };
    }
    return undefined;
  };

  const idField = ({ name, required }: ReturnType<typeof idFields>[number]) => {
    const paths: (string | [string, string])[] = [`settings.${name}`];
    shown.add(`settings.${name}`);
    if (name === ACCOUNT_OF[kind]) {
      paths.push(['externalId', 'meta.account']);
      shown.add('externalId');
    }
    // Another workspace holds the WhatsApp business account: said where it is typed.
    const taken = refusals.some((r) => r.path === 'connectionId' && r.code === 'inbox_route_taken');
    if (name === 'businessAccountId' && taken) {
      paths.push(['connectionId', 'meta.business']);
      shown.add('connectionId');
    }
    const kept = (name === 'pageId' || name === 'instagramAccountId') && inUse[name] !== undefined;
    return (
      <Field
        key={name}
        label={t(`meta.${name}`)}
        required={required}
        help={kept ? t('meta.idInUse') : required ? undefined : t('meta.optionalInstagram')}
        refusal={at(...paths)}
      >
        {(control: FieldControl) => (
          <Input
            {...control}
            data-field={name}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            readOnly={readOnly || kept}
            className={INPUT}
            value={typed[name]}
            onChange={(event) => set(name)(event.target.value)}
          />
        )}
      </Field>
    );
  };

  const fields = idFields(kind, chosen).map(idField);
  return (
    <FormDrawer
      title={t(`meta.addTitle.${kind}`)}
      description={t('meta.description')}
      submitLabel={t('meta.add')}
      working={saving.working}
      readOnly={readOnly}
      error={saving.error}
      shown={shown}
      returnFocus={returnFocus}
      onClose={close}
      onSubmit={() => (replaced.length > 0 ? setAsking(true) : send())}
    >
      {made && saving.error ? (
        <Alert data-slot="connection-kept">
          <AlertDescription>
            {t(held.version === null ? 'meta.maybeKept' : 'meta.kept', { name: held.name })}
          </AlertDescription>
        </Alert>
      ) : null}
      <Field label={t('meta.name')} required refusal={at('name')}>
        {(control) => (
          <Input
            {...control}
            data-field="name"
            dir="auto"
            autoComplete="off"
            readOnly={readOnly}
            className={INPUT}
            value={values.name}
            onChange={(event) => set('name')(event.target.value)}
          />
        )}
      </Field>
      {reuses && !made ? (
        <>
          {connections.isError ? (
            <FailedCall
              error={connections.error}
              onRetry={() => void connections.refetch()}
              retrying={connections.isFetching}
            />
          ) : null}
          {connections.isPending ? <Loading /> : null}
          {offered.length > 0 ? (
            <Field label={t('meta.connection')} refusal={at('connectionId')}>
              {(control) => (
                <select
                  {...control}
                  data-field="chosen"
                  className={SELECT}
                  value={typed.chosen}
                  aria-disabled={readOnly || undefined}
                  onChange={(event) => {
                    if (readOnly) return;
                    const id = event.target.value;
                    const known = prefill(channels.data?.items ?? [], id);
                    setValues((all) => ({
                      ...all,
                      chosen: id,
                      token: '',
                      pageId: id === '' ? all.pageId : (known.pageId ?? ''),
                      instagramAccountId:
                        id === '' ? all.instagramAccountId : (known.instagramAccountId ?? ''),
                    }));
                  }}
                >
                  <option value="">{t('meta.newConnection')}</option>
                  {offered.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          ) : null}
        </>
      ) : null}
      {fields}
      {chosen ? null : (
        <Field
          label={t(`meta.${TOKEN_OF[kind]}`)}
          required={!made}
          help={made ? t('meta.tokenKept') : undefined}
          refusal={at(`secrets.${TOKEN_OF[kind]}`)}
        >
          {(control) => (
            <Input
              {...control}
              data-field="token"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              spellCheck={false}
              readOnly={readOnly}
              className={INPUT}
              value={values.token}
              onChange={(event) => set('token')(event.target.value)}
            />
          )}
        </Field>
      )}
      <Question
        open={asking}
        title={t('meta.replace.title')}
        text={t(`meta.replace.${replaced.length > 1 ? 'both' : (replaced[0] ?? 'both')}`, {
          name: offered.find((c) => c.id === typed.chosen)?.name ?? '',
        })}
        stay={t('common:cancel')}
        go={t('meta.replace.confirm')}
        elsewhere='form [type="submit"]'
        onStay={() => setAsking(false)}
        onGo={send}
      />
    </FormDrawer>
  );
}

function EditMeta({ channel, me, returnFocus, onClose }: ChannelFormProps & { channel: Channel }) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const readOnly = isReadOnly(me);
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  // What a save names; it moves only after a conflict had the channel read again.
  const [base, setBase] = useState(channel);
  const [name, setName] = useState(channel.name);
  const saving = useSend({
    mutationFn: (typed: string) =>
      api.inbox.channels.update({ id: base.id, expectedVersion: base.version, name: typed }),
    onSettled: () => refreshInbox(runtime),
  });
  const conflict = useConflict(saving.error, async () => {
    const read = await channels.refetch({ throwOnError: true });
    const fresh = read.data?.items.find((c) => c.id === channel.id);
    if (fresh) setBase(fresh);
  });
  const account = ACCOUNT_OF[channel.kind as MetaKind];
  return (
    <FormDrawer
      title={t('meta.editTitle')}
      description={t('meta.editDescription')}
      submitLabel={t('meta.save')}
      working={saving.working}
      readOnly={readOnly}
      error={saving.error}
      shown={new Set(['name'])}
      conflict={conflict}
      returnFocus={returnFocus}
      onClose={onClose}
      // Nothing changed: nothing is sent, and the form closes as after a save. Not after a lost
      // answer: that save may have been stored, and `base` does not know.
      onSubmit={() => {
        if (name.trim() === base.name && !answerLost(saving.error)) onClose();
        else saving.send(name.trim(), onClose);
      }}
    >
      <Field
        label={t('meta.name')}
        required
        refusal={refusalsOf(saving.error).find((r) => r.path === 'name')}
      >
        {(control) => (
          <Input
            {...control}
            data-field="name"
            dir="auto"
            autoComplete="off"
            readOnly={readOnly}
            className={INPUT}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <div data-slot="fixed-account" className="flex flex-col gap-1.5">
        <p className="m-0 text-sm font-semibold">{t(`meta.${account}`)}</p>
        <p dir="ltr" className="m-0 self-start text-sm break-all">
          {base.externalId}
        </p>
        <p className="m-0 text-[13px] text-muted-foreground">{t('meta.accountFixed')}</p>
      </div>
    </FormDrawer>
  );
}

export function MetaForm(props: ChannelFormProps) {
  return props.channel === undefined ? (
    <AddMeta {...props} kind={props.kind as MetaKind} />
  ) : (
    <EditMeta {...props} channel={props.channel} />
  );
}
