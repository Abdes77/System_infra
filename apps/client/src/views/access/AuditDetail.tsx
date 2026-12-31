// What one row of the log recorded, as the server answered it (it has already cut what the reader
// may not see). The changes of a record are shown as field, value before and value after, with the
// field names of the reader's configuration; anything else as names and values. Everything is
// text, so markup in a value is shown as it is. No id of a field or of a person stands for a name.
import { formatMoney } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api, configQuery, queryClient } from '../../api';

type Config = Awaited<ReturnType<typeof api.config.resolved>>['config'];
type Field = Config['recordTypes'][number]['fields'][number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The field types whose stored values are ids of something else. */
const LINKS: ReadonlySet<Field['type']> = new Set<Field['type']>([
  'reference',
  'multiReference',
  'user',
  'orgUnit',
  'legalEntity',
  'attachment',
]);

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** An amount as a money field stores it: minor units and their currency. */
const isMoney = (value: unknown): value is { amount: number; currency: string } =>
  isObject(value) && Number.isInteger(value.amount) && typeof value.currency === 'string';

const isEmpty = (detail: unknown) =>
  detail === null ||
  detail === undefined ||
  detail === '' ||
  (typeof detail === 'object' && Object.keys(detail).length === 0);

/** A value of a list or of names and values, as text; nested ones as their JSON. */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '');
}

const Value = ({ children }: { children: ReactNode }) => (
  <div className="max-h-40 overflow-y-auto whitespace-pre-wrap wrap-anywhere">
    <bdi>{children}</bdi>
  </div>
);

function Named({ entries }: { entries: [string, unknown][] }) {
  return (
    <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]">
      {entries.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="font-medium wrap-anywhere">
            <bdi>{name}</bdi>
          </dt>
          <dd className="min-w-0">
            <Value>{asText(value)}</Value>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Changes({ typeId, changes }: { typeId: unknown; changes: [string, unknown][] }) {
  const { t, i18n } = useTranslation('access');
  const config = useQuery(configQuery(), queryClient);
  const type = config.data?.config.recordTypes.find((r) => r.id === typeId);
  const fieldOf = (key: string) => type?.fields.find((f) => f.id === key || f.key === key);
  const people = changes
    .flatMap(([key, pair]) => (fieldOf(key)?.type === 'user' && Array.isArray(pair) ? pair : []))
    .filter((v): v is string => typeof v === 'string' && UUID.test(v));
  const ids = [...new Set(people)].slice(0, 100);
  const names = useQuery(
    {
      queryKey: ['audit', 'people', ids],
      queryFn: () => api.people.list({ ids }),
      enabled: ids.length > 0,
    },
    queryClient,
  );

  const show = (field: Field | undefined, value: unknown): string => {
    if (isEmpty(value)) return t('audit.detail.empty');
    if (typeof value === 'boolean') return t(value ? 'audit.detail.yes' : 'audit.detail.no');
    if (field?.type === 'money' && isMoney(value)) return formatMoney(value, i18n.language);
    const option = (id: unknown) => field?.options?.find((o) => o.id === id);
    const one = (v: unknown): string => {
      const found = option(v);
      if (found) return text(found.label, i18n.language);
      if (typeof v === 'string' && field && LINKS.has(field.type) && UUID.test(v)) {
        const person = names.data?.people.find((p) => p.id === v);
        return person ? person.name || t('audit.by.member') : t('audit.detail.linked');
      }
      return asText(v);
    };
    return Array.isArray(value) ? value.map(one).join(', ') : one(value);
  };

  return (
    <Table aria-label={t('audit.detail.changes')} className="min-w-96 text-sm">
      <TableHeader>
        <TableRow>
          <TableHead>{t('audit.detail.field')}</TableHead>
          <TableHead>{t('audit.detail.old')}</TableHead>
          <TableHead>{t('audit.detail.new')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {changes.map(([key, pair]) => {
          const field = fieldOf(key);
          const [before, after] =
            Array.isArray(pair) && pair.length === 2 ? pair : [undefined, pair];
          return (
            <TableRow key={key}>
              <TableCell className="align-top font-medium whitespace-normal">
                {field ? text(field.name, i18n.language) : t('audit.detail.aField')}
              </TableCell>
              <TableCell className="align-top whitespace-normal">
                <Value>{show(field, before)}</Value>
              </TableCell>
              <TableCell className="align-top whitespace-normal">
                <Value>{show(field, after)}</Value>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function AuditDetail({ objectKind, detail }: { objectKind: string; detail: unknown }) {
  const { t } = useTranslation('access');
  const none = <p className="text-sm text-muted-foreground">{t('audit.noDetails')}</p>;
  if (isEmpty(detail)) return none;

  if (objectKind === 'record' && isObject(detail) && isObject(detail.changes)) {
    const changes = Object.entries(detail.changes);
    // The type and the number of the saved version are bookkeeping of the record itself.
    const rest = Object.entries(detail).filter(
      ([name]) => !['changes', 'typeId', 'version'].includes(name),
    );
    if (changes.length === 0 && rest.length === 0) return none;
    return (
      <div className="flex flex-col gap-3 overflow-x-auto">
        {changes.length > 0 ? <Changes typeId={detail.typeId} changes={changes} /> : null}
        {rest.length > 0 ? <Named entries={rest} /> : null}
      </div>
    );
  }
  if (Array.isArray(detail)) {
    return (
      <ul className="list-disc ps-5 text-sm">
        {detail.map((value, at) => (
          <li key={at}>
            <Value>{asText(value)}</Value>
          </li>
        ))}
      </ul>
    );
  }
  if (isObject(detail)) return <Named entries={Object.entries(detail)} />;
  return <Value>{asText(detail)}</Value>;
}
