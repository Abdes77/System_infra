// The main button of a document's page: "Download PDF" with the progress dialog of the print
// button. It stands where the page has its main button (`MainAction`): in the title row, on a phone
// in the bar; in a drawer, a window and the builder where it is written. In the builder's preview no
// file is made (`print_preview`), which is said in its place.
import { useTranslation } from '@erp/i18n';
import { MainAction } from '@erp/ui';
import { useEffect, useRef } from 'react';
import ProgressDialog from '../blocks/print.button/ProgressDialog.tsx';
import { type PrintRuntime, useBlockRuntime, usePrint } from '../hooks.ts';
import { usePrintJob } from './usePrintJob.ts';

export interface DocumentActionsProps {
  /** The page of the print template. */
  pageId: string;
  recordId: string;
}

export function DocumentActions(props: DocumentActionsProps) {
  const print = usePrint();
  return print ? <Actions {...props} print={print} /> : null;
}

function Actions({ pageId, recordId, print }: DocumentActionsProps & { print: PrintRuntime }) {
  const { t } = useTranslation('print');
  const { building } = useBlockRuntime('DocumentActions');
  const { job, trigger, press, retry, close } = usePrintJob(print);
  const said = useRef<HTMLParagraphElement>(null);
  const refused = job?.refusal === 'print_preview';

  // The pressed button is gone: the text that took its place has the focus.
  useEffect(() => {
    if (refused) said.current?.focus();
  }, [refused]);

  if (building || refused) {
    return (
      <p ref={said} tabIndex={-1} className="text-sm text-muted-foreground outline-none">
        {t('error.print_preview')}
      </p>
    );
  }
  return (
    <>
      <MainAction
        type="button"
        ref={trigger}
        disabled={job !== null}
        onClick={() => press(pageId, recordId)}
      >
        {t('download')}
      </MainAction>
      {job ? (
        <ProgressDialog
          outputId={job.outputId}
          refusal={job.refusal}
          onRetry={retry}
          onClose={close}
        />
      ) : null}
    </>
  );
}
