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
import { type HostProps, hostedPage } from './DrawerHost.tsx';
import { MODAL_PARAM, MODAL_PARAM_PREFIX, modalHref, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';
import { useFocusReturn } from './opener.ts';

export function ModalHost({ only }: HostProps = {}) {
  const rt = useRuntime('ModalHost');
  const { personalRoot } = usePersonal();
  const { t, i18n } = useTranslation();
  const page = hostedPage(rt, MODAL_PARAM, only);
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
          className="inset-0 m-auto h-dvh max-h-none max-w-none translate-x-0 translate-y-0 rtl:translate-x-0 content-start overflow-y-auto rounded-none max-sm:px-[max(1.5rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] max-sm:pt-[max(1.5rem,env(safe-area-inset-top,0px))] max-sm:pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] max-sm:[&>[data-slot=dialog-close]]:end-[max(1rem,env(safe-area-inset-left,0px),env(safe-area-inset-right,0px))] max-sm:[&>[data-slot=dialog-close]]:top-[max(1rem,env(safe-area-inset-top,0px))] sm:h-fit sm:max-h-[85vh] sm:max-w-2xl sm:rounded-lg"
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
