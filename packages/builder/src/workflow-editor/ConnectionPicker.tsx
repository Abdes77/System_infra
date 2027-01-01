// The connection of a call and one of its operations, chosen from the connections of the
// workspace, as the data source editor draws them (the loader is its `useConnections`). A step
// stores the connection's id and may use every operation. Without the feature, without the client
// (staff) or with a failed load the stored ids stay, are shown and are explained. It asks for the
// connections as soon as it is mounted.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Label } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import { useBuilder } from '../context.tsx';
import { useConnections } from '../datasource-editor/connections.ts';
import type { Connection, ConnectorType, Operation } from '../datasource-editor/model.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { TARGET } from './AddStep.tsx';

/**
 * Inputs whose value is a secret the server makes (a webhook's signing key). A step holds no secret,
 * so an operation that takes one is not offered, and a stored one is not shown.
 */
export const SECRET_INPUTS: ReadonlySet<string> = new Set(['signingKey']);

/** The connector type with the operations a step may call. */
function forSteps(type: ConnectorType | undefined): ConnectorType | undefined {
  return (
    type && {
      ...type,
      operations: type.operations.filter((o) => !o.input.some((f) => SECRET_INPUTS.has(f.name))),
    }
  );
}

export interface Choice {
  connectionId: string;
  operation: string;
}

/** What is known of the choice that stands: nothing of it while the connections are not there. */
export interface Chosen {
  ready: boolean;
  type?: ConnectorType | undefined;
  operation?: Operation | undefined;
}

export interface ConnectionPickerProps extends Choice {
  /** `from` and `to`: the connector types of the connection before and after. */
  onChange(
    next: Choice,
    types: { from: ConnectorType | undefined; to: ConnectorType | undefined },
  ): void;
  errors?: { connection?: readonly string[]; operation?: readonly string[] };
  /** Drawn under the two choices. */
  children?: (chosen: Chosen) => ReactNode;
}

export function ConnectionPicker(props: ConnectionPickerProps) {
  const { connectionId, operation, onChange, errors = {}, children } = props;
  const { t } = useTranslation(['workflowEditor', 'connectors']);
  const { api, features } = useBuilder();
  const { connections, retry } = useConnections(api, features);
  const id = useId();

  const ready = connections.status === 'ready' ? connections : undefined;
  const loading = connections.status === 'loading';
  const typeOf = (c: Connection | undefined) =>
    forSteps(ready?.types.find((x) => x.key === c?.connector));
  const connection = ready?.items.find((c) => c.id === connectionId);
  const type = typeOf(connection);
  const chosen = type?.operations.find((o) => o.key === operation);
  const words = (key: string) => t(key as never) as string;
  const connectionName = (c: Connection) => {
    const of = typeOf(c);
    const name = t('steps.callConnector.option', {
      name: c.name,
      connector: of ? words(of.nameKey) : c.connector,
    });
    return c.status === 'disabled' ? t('steps.callConnector.disabledOption', { name }) : name;
  };
  const note = !ready
    ? null
    : connectionId === ''
      ? ready.items.length === 0
        ? 'none'
        : null
      : !connection
        ? 'gone'
        : connection.status === 'disabled'
          ? 'disabled'
          : type?.enabled
            ? null
            : 'connectorOff';

  const connectionErrors = errors.connection ?? [];
  const operationErrors = errors.operation ?? [];
  const described = (...ids: (string | false)[]) => ids.filter(Boolean).join(' ') || undefined;

  return (
    <div data-slot="connection-picker" className="flex min-w-0 flex-col gap-4">
      {connections.status === 'off' ? (
        <p data-slot="connections-off" className="m-0 text-sm text-muted-foreground">
          {t(`steps.callConnector.off.${connections.why}`)}
        </p>
      ) : null}
      {connections.status === 'failed' ? (
        <Alert variant="destructive" data-slot="connections-failed">
          <AlertDescription>
            <p className="m-0">{t('steps.callConnector.failed')}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              style={TARGET}
              aria-disabled={connections.retrying || undefined}
              onClick={() => (connections.retrying ? undefined : retry())}
            >
              {t('steps.callConnector.tryAgain')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {loading ? (
        <p role="status" className="m-0 text-sm text-muted-foreground">
          {t('steps.callConnector.loading')}
        </p>
      ) : null}
      {ready || loading ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-connection`}>{t('steps.callConnector.connection')}</Label>
            <select
              id={`${id}-connection`}
              data-slot="connection"
              className={selectClass}
              style={TARGET}
              value={connectionId}
              aria-invalid={connectionErrors.length > 0 || undefined}
              aria-describedby={described(
                note !== null && `${id}-note`,
                connectionErrors.length > 0 && `${id}-connection-problem`,
              )}
              onChange={(e) => {
                const next = e.target.value;
                onChange(
                  { connectionId: next, operation },
                  { from: type, to: typeOf(ready?.items.find((c) => c.id === next)) },
                );
              }}
            >
              <option value="">{t('steps.callConnector.choose')}</option>
              {connectionId !== '' && !connection ? (
                <option value={connectionId}>
                  {loading ? connectionId : t('steps.callConnector.unknown', { key: connectionId })}
                </option>
              ) : null}
              {(ready?.items ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {connectionName(c)}
                </option>
              ))}
            </select>
            {note ? (
              <p id={`${id}-note`} data-slot="connection-note" className="m-0 text-sm">
                {t(`steps.callConnector.note.${note}`)}
              </p>
            ) : null}
            <ErrorList id={`${id}-connection-problem`} errors={connectionErrors} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-operation`}>{t('steps.callConnector.operation')}</Label>
            <select
              id={`${id}-operation`}
              data-slot="operation"
              className={selectClass}
              style={TARGET}
              value={operation}
              aria-invalid={operationErrors.length > 0 || undefined}
              aria-describedby={described(operationErrors.length > 0 && `${id}-operation-problem`)}
              onChange={(e) =>
                onChange({ connectionId, operation: e.target.value }, { from: type, to: type })
              }
            >
              <option value="">{t('steps.callConnector.choose')}</option>
              {operation !== '' && !chosen ? (
                <option value={operation}>
                  {loading ? operation : t('steps.callConnector.unknown', { key: operation })}
                </option>
              ) : null}
              {(type?.operations ?? []).map((o) => (
                <option key={o.key} value={o.key}>
                  {words(o.labelKey)}
                </option>
              ))}
            </select>
            <ErrorList id={`${id}-operation-problem`} errors={operationErrors} />
          </div>
        </>
      ) : connectionId === '' ? null : (
        <dl data-slot="stored-call" className="m-0 text-sm">
          <dt className="text-muted-foreground">{t('steps.callConnector.connection')}</dt>
          <dd className="m-0" dir="ltr">
            <code>{connectionId}</code>
          </dd>
          <dt className="text-muted-foreground">{t('steps.callConnector.operation')}</dt>
          <dd className="m-0" dir="ltr">
            <code>{operation}</code>
          </dd>
        </dl>
      )}
      {children?.({ ready: ready !== undefined, type, operation: chosen })}
    </div>
  );
}
