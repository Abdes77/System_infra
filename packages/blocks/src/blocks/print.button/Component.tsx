// The print button in the page: absent without a record or a template of the person; one
// template is a button, several are a menu of their titles. A press asks for the file and opens
// the progress dialog; one file at a time.
import { text as pickText, useTranslation } from '@erp/i18n';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { type BlockDataError, type PrintRuntime, usePageScope, usePrint } from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import ProgressDialog from './ProgressDialog.tsx';
import type { PrintButtonSettings } from './settings.ts';

/** The file asked for while the dialog is open; `refusal` is the code of a refused request. */
interface Job {
  pageId: string;
  recordId: string;
  outputId: string | null;
  refusal: string | null;
}

export default function PrintButtonBlock(props: BlockProps<PrintButtonSettings>) {
  const print = usePrint();
  return print ? <PrintButton {...props} print={print} /> : null;
}

function PrintButton({
  id,
  settings,
  print,
}: BlockProps<PrintButtonSettings> & { print: PrintRuntime }) {
  const { t, i18n } = useTranslation(['print', 'records']);
  const { scope } = usePageScope();
  const recordId = resolveRecordId(settings.recordId, scope);
  // Without the status: while the first question runs or after it failed there are none, and one
  // failed poll later keeps the last answer.
  const { templates } = print.useTemplates(settings.typeId);
  const [job, setJob] = useState<Job | null>(null);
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

  const offered = settings.templatePageId
    ? templates.filter((template) => template.pageId === settings.templatePageId)
    : templates;
  const [first] = offered;
  const shown = first !== undefined && recordId !== null;
  // The dialog stays until it is closed, whatever becomes of the button: drawn a second time it
  // would download the file again.
  if (!shown && job === null) return null;

  const ask = (pageId: string, forRecord: string) => {
    if (asking.current) return;
    asking.current = true;
    const mine = ++request.current;
    const asked: Job = { pageId, recordId: forRecord, outputId: null, refusal: null };
    setJob(asked);
    const settle = (result: Partial<Job>) => {
      // Closed meanwhile: the file is still made, the screen asks no more.
      if (mine !== request.current) return;
      asking.current = false;
      setJob({ ...asked, ...result });
    };
    print.render({ pageId, recordId: forRecord }).then(
      ({ outputId }) => settle({ outputId }),
      (error: BlockDataError) => settle({ refusal: error.issues?.[0]?.code ?? error.code }),
    );
  };
  const press = (pageId: string) => {
    if (open.current || recordId === null) return;
    open.current = true;
    ask(pageId, recordId);
  };
  const close = () => {
    open.current = false;
    asking.current = false;
    request.current++;
    returnFocus.current = true;
    setJob(null);
  };

  const text = (settings.label && pickText(settings.label, i18n.language)) || t('print:download');
  const button = { type: 'button', ref: trigger, disabled: job !== null } as const;

  return (
    <div data-slot="print-button-block" data-block-id={id}>
      {!shown ? null : offered.length === 1 ? (
        <Button {...button} className="max-sm:h-11" onClick={() => press(first.pageId)}>
          {text}
        </Button>
      ) : (
        // Not modal: a modal menu that opens a dialog leaves the page without pointer events.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button {...button} className="max-sm:h-11">
              {text}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(event) => {
              // A chosen title opens the dialog, which holds the focus.
              if (open.current) event.preventDefault();
            }}
          >
            {offered.map((template) => (
              <DropdownMenuItem
                key={template.pageId}
                className="min-h-9 max-sm:min-h-11"
                onSelect={() => press(template.pageId)}
              >
                {template.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {job ? (
        <ProgressDialog
          outputId={job.outputId}
          refusal={job.refusal}
          onRetry={() => ask(job.pageId, job.recordId)}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
