// The "Export" and "Import" entries of the list toolbar (feature `records.csv`). Export gives the
// records the list shows (its filter and sort) as a file; import reads a chosen file, reports a
// dry run first (counts and the first row errors) and writes only after the user confirms. The
// server does all the work with the user's own permissions; this only shows what it answers.
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Button } from '@erp/ui';
import { type ChangeEvent, useState } from 'react';
import type { RecordSort } from '../../contract.ts';
import type { BlockDataError, CsvImportResult, CsvTransfer } from '../../hooks.ts';

type Mode = 'create' | 'upsert';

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

export interface CsvToolsProps {
  csv: CsvTransfer;
  typeId: string;
  /** The file name without its extension. */
  name: string;
  filter: Expr | undefined;
  sort: RecordSort[];
  canImport: boolean;
}

export function CsvTools({ csv, typeId, name, filter, sort, canImport }: CsvToolsProps) {
  const { t } = useTranslation('records');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);

  const exportNow = async () => {
    setBusy(true);
    setFailure(null);
    setTruncated(false);
    try {
      const out = await csv.exportCsv({
        typeId,
        ...(filter ? { filter } : {}),
        ...(sort.length > 0 ? { sort } : {}),
      });
      download(`${name}.csv`, out.csv);
      setTruncated(out.truncated);
    } catch (error) {
      setFailure(codeOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="max-md:min-h-[2.75rem]"
        data-slot="csv-export"
        disabled={busy}
        onClick={() => void exportNow()}
      >
        {t('list.csv.export')}
      </Button>
      {canImport ? (
        <Button
          type="button"
          variant="outline"
          className="max-md:min-h-[2.75rem]"
          data-slot="csv-import-open"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {t('list.csv.import')}
        </Button>
      ) : null}
      {failure ? (
        <span role="alert" className="text-destructive text-sm">
          {t(failure === 'FORBIDDEN' ? 'list.csv.forbidden' : 'list.csv.failed')}
        </span>
      ) : null}
      {truncated ? (
        <span className="text-muted-foreground text-sm">{t('list.csv.truncated')}</span>
      ) : null}
      {open && canImport ? (
        <ImportPanel csv={csv} typeId={typeId} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function ImportPanel({
  csv,
  typeId,
  onClose,
}: {
  csv: CsvTransfer;
  typeId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('records');
  const [mode, setMode] = useState<Mode>('create');
  const [text, setText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [report, setReport] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  /** Sends the file; a dry run first, the real import after the confirmation. */
  const send = async (file: string, how: Mode, dryRun: boolean) => {
    setBusy(true);
    setFailure(null);
    try {
      setReport(await csv.importCsv({ typeId, mode: how, dryRun, csv: file }));
    } catch (error) {
      setReport(null);
      setFailure(codeOf(error));
    } finally {
      setBusy(false);
    }
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    setText(content);
    setFileName(file.name);
    setReport(null);
    await send(content, mode, true);
  };
  const onMode = async (next: Mode) => {
    setMode(next);
    setReport(null);
    if (text !== null) await send(text, next, true);
  };

  const confirmable = report?.dryRun === true && report.created + report.updated > 0;
  return (
    <fieldset
      data-slot="csv-import"
      className="flex w-full min-w-0 flex-col gap-2 rounded-md border p-3"
    >
      <legend className="sr-only">{t('list.csv.import')}</legend>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm">
          <span>{t('list.csv.file')}</span>
          <input
            type="file"
            accept=".csv,text/csv"
            data-slot="csv-file"
            onChange={(e) => void onFile(e)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span>{t('list.csv.mode')}</span>
          <select
            data-slot="csv-mode"
            className="rounded-md border bg-background px-2 py-1"
            value={mode}
            onChange={(e) => void onMode(e.target.value as Mode)}
          >
            <option value="create">{t('list.csv.modeCreate')}</option>
            <option value="upsert">{t('list.csv.modeUpsert')}</option>
          </select>
        </label>
        <Button type="button" variant="ghost" size="sm" className="ms-auto" onClick={onClose}>
          {t('list.csv.close')}
        </Button>
      </div>
      {busy ? <p className="text-muted-foreground text-sm">{t('list.csv.working')}</p> : null}
      {failure ? (
        <p role="alert" className="text-destructive text-sm">
          {t(failure === 'FORBIDDEN' ? 'list.csv.forbidden' : 'list.csv.failed')}
        </p>
      ) : null}
      {report ? <Report report={report} fileName={fileName} /> : null}
      {confirmable && text !== null ? (
        <div>
          <Button
            type="button"
            size="sm"
            data-slot="csv-confirm"
            disabled={busy}
            onClick={() => void send(text, mode, false)}
          >
            {t('list.csv.confirm')}
          </Button>
        </div>
      ) : null}
    </fieldset>
  );
}

function Report({ report, fileName }: { report: CsvImportResult; fileName: string }) {
  const { t } = useTranslation('records');
  return (
    <div
      data-slot="csv-report"
      data-dry-run={report.dryRun}
      className="flex flex-col gap-1 text-sm"
    >
      <p>
        {t(report.dryRun ? 'list.csv.dryRun' : 'list.csv.done', { name: fileName })}{' '}
        <span data-slot="csv-counts">
          {t('list.csv.counts', {
            rows: report.rows,
            created: report.created,
            updated: report.updated,
            failed: report.failed,
          })}
        </span>
      </p>
      {report.errors.length > 0 ? (
        <table data-slot="csv-errors" className="w-full text-start">
          <thead>
            <tr>
              <th className="text-start">{t('list.csv.row')}</th>
              <th className="text-start">{t('list.csv.field')}</th>
              <th className="text-start">{t('list.csv.problem')}</th>
            </tr>
          </thead>
          <tbody>
            {report.errors.map((e) => (
              <tr key={`${e.row}-${e.field ?? ''}-${e.message}`} data-row={e.row}>
                <td>{e.row}</td>
                <td>{e.field ?? ''}</td>
                <td>{t(`list.csv.issue.${e.message}`, { defaultValue: e.message })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
