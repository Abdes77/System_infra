// One file asked for by a press and followed in the progress dialog, for every button that makes a
// PDF of a record: one file at a time, a late answer of a closed dialog left alone, and the focus
// back on the pressed button when the dialog closes.
import { useEffect, useRef, useState } from 'react';
import type { BlockDataError, PrintRuntime } from '../hooks.ts';

/** The file asked for while the dialog is open; `refusal` is the code of a refused request. */
export interface PrintJob {
  pageId: string;
  recordId: string;
  outputId: string | null;
  refusal: string | null;
}

export function usePrintJob(print: Pick<PrintRuntime, 'render'>) {
  const [job, setJob] = useState<PrintJob | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Refs, not state: a second press arrives before the next render.
  const open = useRef(false);
  const asking = useRef(false);
  const request = useRef(0);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (job !== null || !returnFocus.current) return;
    returnFocus.current = false;
    trigger.current?.focus();
  }, [job]);

  const ask = (pageId: string, recordId: string) => {
    if (asking.current) return;
    asking.current = true;
    const mine = ++request.current;
    const asked: PrintJob = { pageId, recordId, outputId: null, refusal: null };
    setJob(asked);
    const settle = (result: Partial<PrintJob>) => {
      // Closed meanwhile: the file is still made, the screen asks no more.
      if (mine !== request.current) return;
      asking.current = false;
      setJob({ ...asked, ...result });
    };
    print.render({ pageId, recordId }).then(
      ({ outputId }) => settle({ outputId }),
      (error: BlockDataError) => settle({ refusal: error.issues?.[0]?.code ?? error.code }),
    );
  };

  return {
    job,
    /** For the button that is pressed. */
    trigger,
    /** Whether the dialog is open or about to be. */
    isOpen: () => open.current,
    press(pageId: string, recordId: string) {
      if (open.current) return;
      open.current = true;
      ask(pageId, recordId);
    },
    retry() {
      if (job) ask(job.pageId, job.recordId);
    },
    close() {
      open.current = false;
      asking.current = false;
      request.current++;
      returnFocus.current = true;
      setJob(null);
    },
  };
}
