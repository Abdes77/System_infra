// The modal window: the page named by the query parameter `modal=<pageId>`, with its parameters as
// `modal.<name>`, shown in a dialog centred over whatever page is open (full screen on a narrow
// screen). Closing it (the close button, Escape, a click outside) removes the modal from the
// address; the address alone decides what is shown. The dialog keeps the focus inside while it is
// open and gives it back to the element that opened it.
import { text, useTranslation } from '@erp/i18n';
import { Dialog, DialogContent, DialogHeader, DialogTitle, InlineActions } from '@erp/ui';
import { usePersonal } from '../personal/usePersonal.ts';
import { BlockTree } from './BlockTree.tsx';
import { useRuntime } from './context.tsx';
import { MODAL_PARAM, MODAL_PARAM_PREFIX, modalHref, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';
import { useFocusReturn } from './opener.ts';
import { openablePage } from './PageView.tsx';
import { WINDOW_CLASS } from './window-class.ts';

export function ModalHost() {
  const rt = useRuntime('ModalHost');
  const { personalRoot } = usePersonal();
  const { t, i18n } = useTranslation();
  const page = openablePage(rt, rt.location.query.get(MODAL_PARAM));
  const isOpen = page !== undefined;
  const onCloseAutoFocus = useFocusReturn(isOpen);
  const close = () => rt.navigate(modalHref(rt.location, null));
  return (
    <Dialog
      open={page !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {page ? (
        <DialogContent
          closeLabel={t('common:close')}
          data-page-id={page.id}
          aria-describedby={undefined}
          data-modal-host=""
          onCloseAutoFocus={onCloseAutoFocus}
          className={WINDOW_CLASS}
        >
          <DialogHeader>
            <DialogTitle>{text(page.title, i18n.language)}</DialogTitle>
          </DialogHeader>
          <OpenPageProvider
            key={page.id}
            page={page}
            params={readParams(page.params, rt.location.query, MODAL_PARAM_PREFIX)}
          >
            <div data-slot="modal-page" className="flex flex-col gap-4">
              <InlineActions>
                <BlockTree node={personalRoot(page)} />
              </InlineActions>
            </div>
          </OpenPageProvider>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
