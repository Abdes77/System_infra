// A new access token for the connection of a Meta channel. Only the connection changes; the
// channel is not touched. The connection's version is read when the drawer opens.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type RefObject, useState } from 'react';
import { api, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { SECRET_MUTATION } from '../../connections';
import type { Channel } from '../kinds';
import { useConflict } from '../parts/conflict';
import { refusalAt } from '../parts/error-text';
import { FailedCall } from '../parts/failed-call';
import { Field } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { Loading } from '../parts/loading';
import { isReadOnly } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import { type MetaKind, TOKEN_OF } from './meta-flow';
import { connectionsQuery, refreshConnected } from './meta-queries';

export function NewToken({
  channel,
  me,
  returnFocus,
  onSaved,
  onClose,
}: {
  channel: Channel;
  me: PageMe;
  returnFocus: RefObject<HTMLElement | null>;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const readOnly = isReadOnly(me);
  const secret = TOKEN_OF[channel.kind as MetaKind];
  const path = `secrets.${secret}`;
  const connections = useQuery(
    { ...connectionsQuery(), retry: false, refetchOnWindowFocus: false, staleTime: 0 },
    queryClient,
  );
  const connection = connections.data?.items.find((c) => c.id === channel.connectionId);
  const [token, setToken] = useState('');
  const saving = useSend({
    ...SECRET_MUTATION,
    mutationFn: async (typed: { id: string; version: number; token: string }) => {
      if (typed.token === '') {
        throw Object.assign(new Error('not sent'), {
          code: 'VALIDATION',
          data: { issues: [{ path, code: 'secret_required' }] },
        });
      }
      return api.connections.update({
        id: typed.id,
        expectedVersion: typed.version,
        secrets: { [secret]: typed.token },
      });
    },
    onSettled: () => refreshConnected(runtime),
  });
  const conflict = useConflict(saving.error, () => connections.refetch({ throwOnError: true }));

  return (
    <FormDrawer
      title={t('meta.token.title', { name: channel.name })}
      description={t(channel.kind === 'whatsapp' ? 'meta.token.text' : 'meta.token.textPage')}
      submitLabel={t('meta.token.save')}
      working={saving.working}
      readOnly={readOnly}
      error={saving.error}
      shown={new Set([path])}
      conflict={conflict}
      returnFocus={returnFocus}
      onClose={onClose}
      onSubmit={() => {
        if (!connection) return;
        saving.send({ id: connection.id, version: connection.version, token: token.trim() }, () => {
          onSaved();
          onClose();
        });
      }}
    >
      {connections.isError ? (
        <FailedCall
          error={connections.error}
          onRetry={() => void connections.refetch()}
          retrying={connections.isFetching}
        />
      ) : null}
      {connections.isPending ? <Loading /> : null}
      {connections.data && !connection ? (
        <p data-slot="connection-gone" className="m-0 text-sm">
          {t('meta.token.gone')}
        </p>
      ) : null}
      {connection ? (
        <Field label={t(`meta.${secret}`)} required refusal={refusalAt(saving.error, path)}>
          {(control) => (
            <Input
              {...control}
              data-field="token"
              type="password"
              dir="ltr"
              autoComplete="new-password"
              spellCheck={false}
              readOnly={readOnly}
              className="max-md:h-11"
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          )}
        </Field>
      ) : null}
    </FormDrawer>
  );
}
