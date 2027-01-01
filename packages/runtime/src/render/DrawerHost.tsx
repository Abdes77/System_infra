// The drawer: the page named by the query parameter `drawer=<pageId>`, with its parameters as
// `drawer.<name>`, shown in a sheet at the end side over whatever page is open. Closing the sheet
// removes the drawer from the address; the address alone decides what is shown, and the focus goes
// back to the element that opened it. When a modal window is open too, Escape closes the window
// first, also when the drawer is the upper layer.
import { text, useTranslation } from '@erp/i18n';
import { InlineActions, Sheet, SheetContent, SheetHeader, SheetTitle } from '@erp/ui';
import { usePersonal } from '../personal/usePersonal.ts';
import { BlockTree } from './BlockTree.tsx';
import { useRuntime } from './context.tsx';
import {
  DRAWER_PARAM,
  DRAWER_PARAM_PREFIX,
  drawerHref,
  MODAL_PARAM,
  modalHref,
  readParams,
} from './location.ts';
import { OpenPageProvider } from './OpenPageProvider.tsx';
import { useFocusReturn } from './opener.ts';
import { openablePage } from './PageView.tsx';

export function DrawerHost() {
  const rt = useRuntime('DrawerHost');
  const { personalRoot } = usePersonal();
  const { t, i18n } = useTranslation();
  const page = openablePage(rt, rt.location.query.get(DRAWER_PARAM));
  const onCloseAutoFocus = useFocusReturn(page !== undefined);
  const close = () => rt.navigate(drawerHref(rt.location, null));
  const modalOpen = openablePage(rt, rt.location.query.get(MODAL_PARAM)) !== undefined;
  return (
    <Sheet
      open={page !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {page ? (
        <SheetContent
          side="end"
          closeLabel={t('common:close')}
          data-page-id={page.id}
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={(event) => {
            if (!modalOpen) return;
            event.preventDefault();
            rt.navigate(modalHref(rt.location, null));
          }}
          className="w-full overflow-y-auto sm:max-w-xl"
        >
          <SheetHeader>
            <SheetTitle>{text(page.title, i18n.language)}</SheetTitle>
          </SheetHeader>
          <OpenPageProvider
            key={page.id}
            page={page}
            params={readParams(page.params, rt.location.query, DRAWER_PARAM_PREFIX)}
            drawer
          >
            <div data-slot="drawer-page" className="flex flex-col gap-4 px-4 pb-4">
              <InlineActions>
                <BlockTree node={personalRoot(page)} />
              </InlineActions>
            </div>
          </OpenPageProvider>
        </SheetContent>
      ) : null}
    </Sheet>
  );
}
