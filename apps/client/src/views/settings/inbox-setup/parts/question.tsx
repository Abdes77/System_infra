// A question before something is done, over the page or a drawer: what follows, and two buttons.
// It has no trigger of its own, so it gives the focus back to what held it when it opened; when
// that is gone, or held none (a browser may not focus a pressed button), to `elsewhere`.
import { useTranslation } from '@erp/i18n';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useRef } from 'react';
import { ActionButton } from './action-button';

export function Question({
  open,
  title,
  text,
  stay,
  go,
  elsewhere,
  onStay,
  onGo,
}: {
  open: boolean;
  title: string;
  text: string;
  /** The words of "no" and of "yes". */
  stay: string;
  go: string;
  /** The selector of what takes the focus when the way back is lost. */
  elsewhere: string;
  onStay: () => void;
  onGo: () => void;
}) {
  const { t } = useTranslation('channels');
  const opener = useRef<Element | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) opener.current = document.activeElement;
  wasOpen.current = open;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onStay())}>
      <DialogContent
        closeLabel={t('common:close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const back = [opener.current, document.querySelector(elsewhere)].find(
            (e) => e instanceof HTMLElement && e !== document.body && e.isConnected,
          );
          (back as HTMLElement | undefined)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <ActionButton variant="outline" data-action="stay" onClick={onStay}>
            {stay}
          </ActionButton>
          <ActionButton variant="destructive" data-action="go" onClick={onGo}>
            {go}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
