// The button of a row that ends a public link for good, with the question before it. Each row calls
// on its own, so only the row that is worked on is busy.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type InfiniteData, useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { type api, queryClient } from '../../../api';
import { ownWork } from '../../../own-api';
import { lineHasFocus } from '../portal/PersonActions';
import { LINKS_KEY, type PortalLinkRow } from './queries';
import { refusalOf } from './texts';

type Listing = InfiniteData<Awaited<ReturnType<typeof api.portalLinks.list>>>;

/** The list with the row as the server answered it. */
const withRow = (list: Listing | undefined, row: PortalLinkRow): Listing | undefined =>
  list && {
    ...list,
    pages: list.pages.map((page) => ({
      ...page,
      links: page.links.map((link) => (link.id === row.id ? row : link)),
    })),
  };

export function RevokeLink({
  link,
  name,
  which,
  onSaid,
}: {
  link: PortalLinkRow;
  /** What the list calls the record. */
  name: string;
  /** What tells the link from the others to a record of that name; without one, the name is enough. */
  which: string | undefined;
  /** `focus`: the person is still where the action left them, so the line may take the focus. */
  onSaid: (text: string, failed: boolean, focus: boolean) => void;
}) {
  const { t } = useTranslation('portalSettings');
  const [work] = useState(ownWork);
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  async function after(text: string, failed: boolean) {
    await work.cache.invalidateQueries({ queryKey: LINKS_KEY });
    if (!work.cache.mine()) return;
    const at = document.activeElement;
    onSaid(text, failed, !at?.isConnected || at === document.body || at === button.current);
  }
  const revoking = useMutation(
    {
      mutationFn: () => work.api.portalLinks.revoke({ id: link.id }),
      onSuccess: async (row) => {
        // Should the list not be read again now, it does not say that the link still opens.
        await work.cache.cancelQueries({ queryKey: LINKS_KEY });
        work.cache.setQueriesData<Listing>({ queryKey: LINKS_KEY }, (old) => withRow(old, row));
        await after(t('links.revoke.done', { record: name }), false);
      },
      onError: (error) => after(t(refusalOf('revoke', error).general ?? ''), true),
    },
    queryClient,
  );
  const busy = revoking.isPending;

  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        aria-label={
          which
            ? t('links.revoke.namedWhich', { record: name, which })
            : t('links.revoke.named', { record: name })
        }
        aria-disabled={busy || undefined}
        className="self-start aria-disabled:opacity-50 max-md:h-11"
        onClick={() => {
          if (!busy) setAsking(true);
        }}
      >
        {t(busy ? 'links.revoke.working' : 'links.revoke.button')}
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          closeLabel={t('common:close')}
          className="bg-card"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!lineHasFocus()) button.current?.focus();
          }}
        >
          <DialogHeader className="px-6 sm:ps-0">
            <DialogTitle className="leading-snug wrap-anywhere">
              {t('links.revoke.title', { record: name })}
            </DialogTitle>
            <DialogDescription>
              {which ? (
                <bdi className="block font-medium wrap-anywhere" data-slot="which-link">
                  {which}
                </bdi>
              ) : null}
              {t('links.revoke.text')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setAsking(false);
                revoking.mutate();
              }}
            >
              {t('links.revoke.button')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
