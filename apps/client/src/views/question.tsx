// The question before a change that ends something: what follows, and one button that does it. Used
// by the account page, the sign-in rules and the members page.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type FormEvent, type ReactNode, useRef } from 'react';

interface QuestionProps {
  title: string;
  text: ReactNode;
  confirm: string;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
  /** What gets the keyboard back; without it whatever had it before the question. */
  opener?: () => HTMLElement | null;
  children?: ReactNode;
}

/** Asks before a change and says what follows. */
export function Question(props: QuestionProps) {
  const { title, text, confirm, busy, onConfirm, onClose, opener, children } = props;
  const { t } = useTranslation('common');
  const before = useRef<Element | null>(null);
  function submit(event: FormEvent): void {
    event.preventDefault();
    onConfirm();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        closeLabel={t('close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={() => {
          before.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The answer put the keyboard somewhere already (a problem at its field, another window):
          // it stays there.
          const now = document.activeElement;
          if (now instanceof HTMLElement && now !== document.body && now.isConnected) return;
          const to = opener ? opener() : before.current;
          if (to instanceof HTMLElement && to.isConnected) return to.focus();
          // The change took the button away that asked: go on in the page.
          const main = document.querySelector('main');
          if (!main) return;
          main.tabIndex = -1;
          main.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={submit}>
          {children}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" disabled={busy}>
              {confirm}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
