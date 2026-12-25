// The modal window: the page named by the query parameter `modal=<pageId>`, with its parameters as
// `modal.<name>`, shown in a dialog centred over whatever page is open (full screen on a narrow
// screen). Closing it (the close button, Escape, a click outside) removes the modal from the
// address; the address alone decides what is shown. The dialog keeps the focus inside while it is
// open and gives it back to the element that opened it.
import { text, useTranslation } from '@erp/i18n';
import { Dialog, DialogContent, DialogHeader, DialogTitle, InlineActions } from '@erp/ui';
import { useEffect, useRef } from 'react';
import { BlockTree } from './BlockTree.tsx';
import { useRuntime } from './context.tsx';
import { MODAL_PARAM, MODAL_PARAM_PREFIX, modalHref, readParams } from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';
import { currentOpener, describeOpener, FOCUSABLE, type Opener } from './opener.ts';
import { openablePage } from './PageView.tsx';

export function ModalHost() {
  const rt = useRuntime('ModalHost');
  const { t, i18n } = useTranslation();
  const page = openablePage(rt, rt.location.query.get(MODAL_PARAM));
  const isOpen = page !== undefined;
  // The dialog has no trigger element: while it is closed the element that has the focus is noted
  // (a click on a button focuses it before the action runs), and gets the focus again on closing.
  // A pointer press notes the focusable element pressed too: some browsers (Safari) do not focus a
  // button on a click, and the opener would otherwise be an element focused long before.
  const opener = useRef<Opener | null>(null);
  useEffect(() => {
    if (isOpen) return;
    const onFocus = (event: FocusEvent) => {
      const noted = describeOpener(event.target);
      if (noted) opener.current = noted;
    };
    const onPress = (event: Event) => {
      const target = event.target instanceof Element ? event.target.closest(FOCUSABLE) : null;
      const noted = describeOpener(target);
      if (noted) opener.current = noted;
    };
    document.addEventListener('focusin', onFocus);
    document.addEventListener('pointerdown', onPress, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('pointerdown', onPress, true);
    };
  }, [isOpen]);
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
          onCloseAutoFocus={(event) => {
            const noted = opener.current;
            opener.current = null;
            const el = noted ? currentOpener(noted) : null;
            if (el) {
              event.preventDefault();
              el.focus();
            }
          }}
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
                <BlockTree node={page.root} />
              </InlineActions>
            </div>
          </OpenPageProvider>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
