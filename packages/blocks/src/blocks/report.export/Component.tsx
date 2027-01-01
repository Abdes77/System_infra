// The export buttons of a report page: a press asks for the page as it is now, with every variable
// it declares, empty ones too. The state stands beside the buttons while the file is made; a file
// that is ready is downloaded once by itself, then by "Download" or from "My files".
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import {
  type BlockDataError,
  type OutputsRuntime,
  useOutputs,
  usePageScope,
  useReports,
} from '../../hooks.ts';
import type { ExportSettings } from './settings.ts';
import { downloadErrorKey, failureKey, refusalKey } from './texts.ts';

type Format = ExportSettings['formats'][number];
type Reports = NonNullable<ReturnType<typeof useReports>>;

/** The file asked for last. `refusal` is the catalog key of a refused request: there is no file. */
interface Job {
  userId: string | null;
  format: Format;
  outputId: string | null;
  refusal: string | null;
}

export default function ReportExportBlock(props: BlockProps<ExportSettings>) {
  const reports = useReports();
  const outputs = useOutputs();
  return reports && outputs ? <Export {...props} reports={reports} outputs={outputs} /> : null;
}

function Export({
  id,
  settings,
  reports,
  outputs,
}: BlockProps<ExportSettings> & { reports: Reports; outputs: OutputsRuntime }) {
  const { t, i18n } = useTranslation(['reports', 'print']);
  const userId = usePageScope().scope.user.id;
  const [last, setLast] = useState<Job | null>(null);
  const [refused, setRefused] = useState<{ outputId: string; key: string } | null>(null);
  const buttons = useRef<Partial<Record<Format, HTMLButtonElement | null>>>({});
  const downloaded = useRef<string | null>(null);
  /** The request on its way. A ref, not state: a second press arrives before the next drawing. */
  const asking = useRef<Job | null>(null);

  // What one person asked for is not followed, shown or downloaded for the next.
  const job = last?.userId === userId ? last : null;
  const outputId = job?.outputId ?? null;
  const { output, error } = outputs.useOutput(outputId);
  const ready = output?.state === 'done';

  let problem = job?.refusal ?? null;
  if (problem === null && outputId !== null && !ready) {
    if (output?.state === 'failed' || output?.state === 'expired') {
      problem = failureKey(output.error, i18n);
    } else if (error) problem = failureKey(error.code, i18n);
  }
  const making = job !== null && problem === null && !ready;

  const download = (file: string) => {
    setRefused(null);
    outputs.download(file).catch((e: BlockDataError) => {
      setRefused({ outputId: file, key: downloadErrorKey(e) });
    });
  };
  // Once per file, without a press.
  useEffect(() => {
    if (!ready || outputId === null || downloaded.current === outputId) return;
    downloaded.current = outputId;
    download(outputId);
  });

  // A button that is off loses the focus: it comes back with the button, unless it went elsewhere.
  const format = job?.format;
  useEffect(() => {
    if (making || !format) return;
    const at = document.activeElement;
    if (at === null || at === document.body)
      buttons.current[format]?.focus({ preventScroll: true });
  }, [making, format]);

  const press = (next: Format) => {
    if (making || asking.current?.userId === userId) return;
    const asked: Job = { userId, format: next, outputId: null, refusal: null };
    asking.current = asked;
    setRefused(null);
    setLast(asked);
    const settle = (result: Partial<Job>) => {
      // The next person has asked for a file of their own meanwhile.
      if (asking.current !== asked) return;
      asking.current = null;
      setLast({ ...asked, ...result });
    };
    reports.exportPage({ format: next }).then(
      (made) => settle({ outputId: made.outputId }),
      (e: BlockDataError) => settle({ refusal: refusalKey(e, i18n) }),
    );
  };

  const state = ready ? 'done' : output?.state === 'running' ? 'running' : 'queued';
  const alert = problem ?? (refused && refused.outputId === outputId ? refused.key : null);
  const said = job && problem === null ? t(`reports:export.${state}`) : null;
  const notices = ready ? output.notices : [];

  return (
    <div data-slot="report-export-block" data-block-id={id} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {settings.formats.map((to) => (
            <Button
              key={to}
              ref={(button) => {
                buttons.current[to] = button;
              }}
              type="button"
              variant="outline"
              className="max-sm:h-11 max-sm:grow"
              disabled={making}
              onClick={() => press(to)}
            >
              {t(`reports:export.${to}`)}
            </Button>
          ))}
        </div>
        {/* Both regions are there for a reader also while they are empty (`sr-only`, not hidden),
            so that the first text put into them is heard too. */}
        <p role="status" className={said ? 'text-sm text-muted-foreground' : 'sr-only'}>
          {said}
        </p>
        <p role="alert" className={alert ? 'text-sm text-destructive' : 'sr-only'}>
          {alert ? t(alert) : null}
        </p>
        {ready && outputId !== null ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              className="max-sm:h-11"
              onClick={() => download(outputId)}
            >
              {t('print:files.download')}
            </Button>
            <a
              href="/outputs"
              className="inline-flex items-center text-sm font-semibold text-primary underline-offset-4 hover:underline max-sm:min-h-11"
            >
              {t('print:myFiles')}
            </a>
          </div>
        ) : null}
      </div>
      {notices.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
          {notices.map((notice) => (
            <li key={notice.key}>{t(notice.key, { count: notice.count })}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
