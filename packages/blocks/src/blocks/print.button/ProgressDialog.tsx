// Follows one file from the request to the download: waiting, being made, ready, or why not.
// It knows nothing of templates, so every "Download PDF" can use it.
import { useTranslation } from '@erp/i18n';
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import { type BlockDataError, type PrintRuntime, usePrint } from '../../hooks.ts';

export interface ProgressDialogProps {
  /** The file to follow; null while it is being asked for. */
  outputId: string | null;
  /** The code of a refused request: there is no file then. */
  refusal?: string | null;
  /** Asks for a new file. */
  onRetry(): void;
  onClose(): void;
}

export default function ProgressDialog(props: ProgressDialogProps) {
  const print = usePrint();
  return print ? <Progress {...props} print={print} /> : null;
}

function Progress({
  outputId,
  refusal,
  onRetry,
  onClose,
  print,
}: ProgressDialogProps & { print: PrintRuntime }) {
  const { t, i18n } = useTranslation(['print', 'records']);
  const { output, error } = print.useOutput(outputId);
  const [refused, setRefused] = useState<{ outputId: string; code: string } | null>(null);
  const downloaded = useRef<string | null>(null);
  const ready = output?.state === 'done';

  const download = (id: string) => {
    setRefused(null);
    print.download(id).catch((e: BlockDataError) => {
      setRefused({ outputId: id, code: e.issues?.[0]?.code ?? e.code });
    });
  };
  // Once per file, without a press.
  useEffect(() => {
    if (!ready || outputId === null || downloaded.current === outputId) return;
    downloaded.current = outputId;
    download(outputId);
  });

  let code: string | null = refusal ?? null;
  if (code === null && refused && refused.outputId === outputId) code = refused.code;
  if (code === null && !ready) {
    if (error) code = error.code;
    else if (output?.state === 'failed' || output?.state === 'expired') {
      code = output.error ?? output.state;
    }
  }

  // The text comes from the catalog by the code, never from the server's message.
  const forbidden = code === 'FORBIDDEN';
  let problem: string | null = null;
  if (forbidden) problem = t('print:error.forbidden');
  else if (code !== null) {
    const known = /^[a-z_]+$/.test(code) && i18n.exists(`print:error.${code}`);
    problem = t(`print:error.${known ? code : 'renderer_failed'}`);
  }
  const state = ready ? 'done' : output?.state === 'running' ? 'running' : 'queued';
  const notices = output?.notices ?? [];

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {/* The second press of a double press meets the open dialog: on the overlay, or as Enter on
          the first button, it would close it and the file would never be downloaded. */}
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onPointerDownOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('print:download')}</DialogTitle>
        </DialogHeader>
        {/* Both regions stay in the page, so a reader hears what is put into them. */}
        <p role="status" className="text-sm">
          {problem === null ? t(`print:state.${state}`) : null}
        </p>
        <p role="alert" className="text-sm text-destructive empty:hidden">
          {problem}
        </p>
        {problem === null && notices.length > 0 ? (
          <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
            {notices.map((notice) => (
              <li key={notice.key}>{t(notice.key, { count: notice.count })}</li>
            ))}
          </ul>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" className="max-sm:h-11" onClick={onClose}>
            {t('records:printButton.close')}
          </Button>
          {problem !== null && !forbidden ? (
            <Button type="button" className="max-sm:h-11" onClick={onRetry}>
              {t('records:printButton.tryAgain')}
            </Button>
          ) : null}
          {problem === null && ready && outputId !== null ? (
            <Button type="button" className="max-sm:h-11" onClick={() => download(outputId)}>
              {t('records:printButton.downloadAgain')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
