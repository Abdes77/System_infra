// The "Export" and "Import" entries of the list toolbar (feature `records.csv`). Export gives the
// records the list shows (its filter and sort) as a file and says how many rows it holds and up
// to when its data reaches; import opens its dialog (`ImportDialog.tsx`). The button of the
// import says when one runs on the server. The server does all the work with the user's own
// permissions; this only shows what it answers.
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Button } from '@erp/ui';
import { useRef, useState } from 'react';
import type { RecordSort } from '../../contract.ts';
import { formatDateTime, formatNumber } from '../../fields/format.ts';
import type { BlockDataError, CsvTransfer } from '../../hooks.ts';
import { ImportDialog, useImportJob } from './ImportDialog.tsx';
import { isActive, percentOf } from './import-model.ts';

/** Hands the text to the browser as a download. */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const codeOf = (error: unknown): string => (error as BlockDataError | null)?.code ?? 'UNKNOWN';

interface Given {
  filterKey: string;
  rows: number;
  truncated: boolean;
  asOf: string | undefined;
}

export interface CsvToolsProps {
  csv: CsvTransfer;
  typeId: string;
  /** The file name without its extension. */
  name: string;
  filter: Expr | undefined;
  sort: RecordSort[];
  /** Whether the person may export records of the type; absent: whoever may read them. */
  canExport?: boolean;
  canImport: boolean;
}

export function CsvTools({
  csv,
  typeId,
  name,
  filter,
  sort,
  canExport = true,
  canImport,
}: CsvToolsProps) {
  const { t, i18n } = useTranslation('records');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  /** What the last export gave, and the filter it was made with. */
  const [given, setGiven] = useState<Given | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const job = useImportJob(csv.jobs, typeId);
  const filterKey = JSON.stringify(filter ?? null);
  // A changed filter shows other records: what was said of the file no longer holds.
  if (given && given.filterKey !== filterKey) setGiven(null);

  const exportNow = async () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setGiven(null);
    try {
      const out = await csv.exportCsv({
        typeId,
        ...(filter ? { filter } : {}),
        ...(sort.length > 0 ? { sort } : {}),
      });
      download(`${name}.csv`, out.csv);
      const { rows, truncated, asOf } = out;
      setGiven({ filterKey, rows, truncated, asOf });
    } catch (error) {
      setFailure(codeOf(error));
    } finally {
      setBusy(false);
    }
  };

  const importLabel = !job
    ? t('list.csv.import')
    : isActive(job)
      ? t('list.csv.running', {
          percent: formatNumber(percentOf(job.done, job.rows), i18n.language),
        })
      : open
        ? t('list.csv.import')
        : t('list.csv.finished');

  return (
    <>
      {canExport ? (
        <Button
          type="button"
          variant="outline"
          className="max-md:min-h-[2.75rem]"
          data-slot="csv-export"
          aria-disabled={busy}
          onClick={() => void exportNow()}
        >
          {t('list.csv.export')}
        </Button>
      ) : null}
      {canImport ? (
        <Button
          ref={opener}
          type="button"
          variant="outline"
          className="max-md:min-h-[2.75rem]"
          data-slot="csv-import-open"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {importLabel}
        </Button>
      ) : null}
      {failure ? (
        <span role="alert" className="text-destructive text-sm">
          {t(
            failure === 'FORBIDDEN'
              ? 'list.csv.exportForbidden'
              : failure === 'RATE_LIMITED'
                ? 'limits:rate.write'
                : 'list.csv.exportFailed',
          )}
        </span>
      ) : null}
      <span
        role="status"
        data-slot="csv-exported"
        className="flex flex-wrap gap-x-2 text-muted-foreground text-sm empty:hidden"
      >
        {given ? (
          <>
            <span>
              {t('list.csv.exported', {
                count: given.rows,
                rows: formatNumber(given.rows, i18n.language),
              })}
            </span>
            {given.asOf ? (
              <span>{t('list.csv.asOf', { time: formatDateTime(given.asOf, i18n.language) })}</span>
            ) : null}
            {given.truncated ? <span>{t('list.csv.truncated')}</span> : null}
          </>
        ) : null}
      </span>
      {open && canImport ? (
        <ImportDialog csv={csv} typeId={typeId} opener={opener} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
