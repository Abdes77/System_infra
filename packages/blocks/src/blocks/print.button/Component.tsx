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
import type { BlockProps } from '../../contract.ts';
import { usePrintJob } from '../../document/usePrintJob.ts';
import { type PrintRuntime, usePageScope, usePrint } from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import ProgressDialog from './ProgressDialog.tsx';
import type { PrintButtonSettings } from './settings.ts';

/** A long text wraps in its button: it never makes the page scroll sideways. */
const WRAPS =
  'h-auto min-h-9 max-w-full min-w-0 py-[7px] wrap-anywhere whitespace-normal max-sm:min-h-11';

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
  const { job, trigger, isOpen, press, retry, close } = usePrintJob(print);

  const offered = settings.templatePageId
    ? templates.filter((template) => template.pageId === settings.templatePageId)
    : templates;
  const [first] = offered;
  const shown = first !== undefined && recordId !== null;
  // The dialog stays until it is closed, whatever becomes of the button: drawn a second time it
  // would download the file again.
  if (!shown && job === null) return null;

  const text = (settings.label && pickText(settings.label, i18n.language)) || t('print:download');
  const button = { type: 'button', ref: trigger, disabled: job !== null } as const;

  return (
    <div data-slot="print-button-block" data-block-id={id}>
      {!shown ? null : offered.length === 1 ? (
        <Button {...button} className={WRAPS} onClick={() => press(first.pageId, recordId)}>
          {text}
        </Button>
      ) : (
        // Not modal: a modal menu that opens a dialog leaves the page without pointer events.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button {...button} className={WRAPS}>
              {text}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(event) => {
              // A chosen title opens the dialog, which holds the focus.
              if (isOpen()) event.preventDefault();
            }}
          >
            {offered.map((template) => (
              <DropdownMenuItem
                key={template.pageId}
                className="min-h-9 wrap-anywhere max-sm:min-h-11"
                onSelect={() => press(template.pageId, recordId)}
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
          onRetry={retry}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
