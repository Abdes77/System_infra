// The audit tab of a tenant: its audit log, newest first, with filters and a drawer showing the
// detail JSON of one entry. The server removes record values from the detail (`audit.list`).
import type { AuditEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Input,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../api';
import { EmptyState } from '../shell';

type Filter = { action: string; objectKind: string; actor: string; from: string; to: string };
const NO_FILTER: Filter = { action: '', objectKind: '', actor: '', from: '', to: '' };

/** The filter as the procedure takes it: empty fields left out, local times as ISO instants. */
function toInput(filter: Filter) {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(filter)) {
    const text = value.trim();
    if (text === '') continue;
    out[key] = key === 'from' || key === 'to' ? new Date(text).toISOString() : text;
  }
  return out;
}

export function AuditTab({ tenantId }: { tenantId: string }) {
  const { t, i18n } = useTranslation('admin');
  const [draft, setDraft] = useState<Filter>(NO_FILTER);
  const [applied, setApplied] = useState<Filter>(NO_FILTER);
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const query = useInfiniteQuery({
    queryKey: ['tenants', 'audit', tenantId, applied],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      api.audit.list({ tenantId, cursor: pageParam, limit: 25, filter: toInput(applied) }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  function submit(event: FormEvent) {
    event.preventDefault();
    setApplied(draft);
  }
  const field = (key: keyof Filter, label: string, type = 'text') => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`audit-${key}`}>{label}</Label>
      <Input
        id={`audit-${key}`}
        type={type}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        {field('action', t('audit.filterAction'))}
        {field('objectKind', t('audit.filterObjectKind'))}
        {field('actor', t('audit.filterActor'))}
        {field('from', t('audit.filterFrom'), 'datetime-local')}
        {field('to', t('audit.filterTo'), 'datetime-local')}
        <Button type="submit">{t('audit.apply')}</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft(NO_FILTER);
            setApplied(NO_FILTER);
          }}
        >
          {t('audit.reset')}
        </Button>
      </form>
      {query.isError ? (
        <p role="alert">{t('audit.loadFailed')}</p>
      ) : items.length === 0 && !query.isPending ? (
        <EmptyState title={t('audit.none')} />
      ) : (
        <Table data-slot="audit-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t('audit.time')}</TableHead>
              <TableHead>{t('audit.actor')}</TableHead>
              <TableHead>{t('audit.staffActor')}</TableHead>
              <TableHead>{t('audit.action')}</TableHead>
              <TableHead>{t('audit.object')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((entry) => (
              <TableRow
                key={entry.id}
                data-audit-action={entry.action}
                className="cursor-pointer"
                onClick={() => setOpen(entry)}
              >
                <TableCell>{new Date(entry.at).toLocaleString(i18n.language)}</TableCell>
                <TableCell>{entry.actorUserId ?? t('audit.noUser')}</TableCell>
                <TableCell>{entry.actorStaffId ?? t('audit.noUser')}</TableCell>
                <TableCell>
                  <button type="button" className="underline" onClick={() => setOpen(entry)}>
                    {entry.action}
                  </button>
                </TableCell>
                <TableCell>
                  {entry.objectKind} {entry.objectId}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          disabled={query.isFetchingNextPage}
          onClick={() => query.fetchNextPage()}
        >
          {t('audit.more')}
        </Button>
      ) : null}
      <Sheet open={open !== null} onOpenChange={(value) => !value && setOpen(null)}>
        <SheetContent closeLabel={t('audit.close')}>
          <SheetHeader>
            <SheetTitle>{t('audit.detailTitle')}</SheetTitle>
            <SheetDescription>{t('audit.detailDescription')}</SheetDescription>
          </SheetHeader>
          <pre data-slot="audit-detail" dir="ltr" className="overflow-auto p-4 text-xs">
            {open ? JSON.stringify({ action: open.action, detail: open.detail }, null, 2) : ''}
          </pre>
        </SheetContent>
      </Sheet>
    </div>
  );
}
