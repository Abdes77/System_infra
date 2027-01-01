// "Attach to record": a record type, a record of it, the attachment field (left out when there is
// one), then `print.outputAttach` with the version of the record that was read. A refusal is said
// by the catalog text of its code and the dialog stays open. Loaded when it is first opened, with
// the record search of `@erp/blocks/document`.
import { useRecord } from '@erp/blocks';
import { RecordSearch } from '@erp/blocks/document';
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import { ownCache, toDataError } from '@erp/runtime';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { isRefusal } from '../../../../packages/runtime/src/data/refusal';
import { api, queryClient } from '../api';

export interface AttachDialogProps {
  outputId: string;
  /** The types that have an attachment field the person may write; at least one. */
  types: readonly ResolvedRecordType[];
  onAttached(): void;
  /** The file may have changed (not ready any more): the list is read again. */
  onChanged(): void;
  onClose(): void;
  onReturnFocus(): void;
}

/** The `VALIDATION` codes of a refused attach and the catalog key each is said with. */
const ISSUES: Record<string, string> = {
  too_many: 'files.refusal.too_many',
  read_only: 'files.refusal.read_only',
  unknown_field: 'files.refusal.unknown_field',
  not_attachment: 'files.refusal.not_attachment',
  print_not_ready: 'error.print_not_ready',
  print_unavailable: 'error.print_unavailable',
  print_preview: 'error.print_preview',
  print_stale: 'files.stale',
};

/** The catalog key of a refused attach. */
function refusalKey(code: string, issue: string | undefined): string {
  if (code === 'CONFLICT') return 'files.refusal.conflict';
  if (code === 'FORBIDDEN') return 'files.refusal.forbidden';
  if (code === 'NOT_FOUND') return 'files.refusal.notFound';
  if (code === 'RECORD_TYPE_MOVING') return 'files.refusal.moving';
  return (issue === undefined ? undefined : ISSUES[issue]) ?? 'files.refusal.failed';
}

export default function AttachDialog({
  outputId,
  types,
  onAttached,
  onChanged,
  onClose,
  onReturnFocus,
}: AttachDialogProps) {
  const { t, i18n } = useTranslation(['print', 'records']);
  const id = useId();
  const runtime = useQueryClient();
  const [cache] = useState(() => ownCache(queryClient));
  const [typeId, setTypeId] = useState(types[0]?.id ?? '');
  const [recordId, setRecordId] = useState<string | null>(null);
  const [fieldChoice, setFieldChoice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sent = useRef(false);

  const type = types.find((candidate) => candidate.id === typeId) ?? types[0];
  const fields = type?.fields.filter((f) => f.type === 'attachment' && !f.readonly) ?? [];
  const field = fields.find((f) => f.id === fieldChoice) ?? fields[0];
  const record = useRecord(type?.id ?? '', recordId);
  const row = recordId === null || isRefusal(record.error) ? null : record.row;
  const missing = recordId !== null && record.status !== 'pending' && row === null;
  /** The read failed (the server is away): that says nothing about the record. */
  const failedRead = missing && record.error !== null && !isRefusal(record.error);
  // A record that is gone after a refusal (a conflict reads it again) wins over what was said then.
  const shown = failedRead
    ? 'records:detail.loadFailed'
    : missing
      ? 'files.refusal.notFound'
      : problem;

  const attach = async () => {
    if (!type || !field || !row || sent.current || !cache.mine()) return;
    sent.current = true;
    setSending(true);
    setProblem(null);
    try {
      await api.print.outputAttach({
        outputId,
        typeId: type.id,
        recordId: row.id,
        fieldId: field.id,
        expectedVersion: row.version,
      });
      if (!cache.mine()) return;
      void runtime.invalidateQueries({ queryKey: ['records'] });
      onAttached();
    } catch (error) {
      if (!cache.mine()) return;
      const failure = toDataError(error);
      const issue = failure.issues?.[0]?.code;
      setProblem(refusalKey(failure.code, issue));
      if (failure.code === 'CONFLICT') record.refetch();
      if (issue === 'print_not_ready' || issue === 'print_stale') onChanged();
    } finally {
      sent.current = false;
      setSending(false);
    }
  };

  /** A label and a choice of one of `options`. */
  const choice = (
    name: string,
    label: string,
    value: string,
    options: readonly { id: string; label: string }[],
    onChange: (value: string) => void,
  ) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}-${name}`}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          id={`${id}-${name}`}
          style={{ maxWidth: '23.75rem' }}
          className="w-full bg-card max-sm:data-[size=default]:h-11"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.id} value={option.id} className="min-h-9 max-sm:min-h-11">
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturnFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('attach')}</DialogTitle>
          <DialogDescription>{t('attachNotice')}</DialogDescription>
        </DialogHeader>
        {type ? (
          <>
            {choice(
              'type',
              t('files.type'),
              type.id,
              types.map((x) => ({ id: x.id, label: pickText(x.name, i18n.language) })),
              (next) => {
                setTypeId(next);
                setRecordId(null);
                setFieldChoice(null);
                setProblem(null);
              },
            )}
            <RecordSearch
              key={type.id}
              typeId={type.id}
              recordTypes={types}
              value={recordId}
              label={t('preview.record')}
              onChange={(next) => {
                setRecordId(next);
                setProblem(null);
              }}
            />
            {field && fields.length > 1
              ? choice(
                  'field',
                  t('files.field'),
                  field.id,
                  fields.map((x) => ({ id: x.id, label: pickText(x.name, i18n.language) })),
                  setFieldChoice,
                )
              : null}
          </>
        ) : null}
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {shown === null ? null : t(shown)}
        </p>
        {failedRead ? (
          <Button
            type="button"
            variant="outline"
            className="self-start max-sm:h-11"
            onClick={() => record.refetch()}
          >
            {t('files.tryAgain')}
          </Button>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" className="max-sm:h-11" onClick={onClose}>
            {t('records:printButton.close')}
          </Button>
          <Button
            type="button"
            className="max-sm:h-11"
            disabled={!row || !field || sending}
            onClick={() => void attach()}
          >
            {t('files.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
