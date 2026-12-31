// A question before something is lost: deleting a source, dropping a source not saved yet. It
// stays open while its call runs, so that a refusal is seen in it, and gives the focus back to
// what opened it, or to `fallback` when that is gone with the deleted source.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type ReactNode, type RefObject, useRef } from 'react';

export function Confirm({
  title,
  text,
  children,
  confirm,
  busy = false,
  error,
  fallback,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  children?: ReactNode;
  confirm: string;
  busy?: boolean;
  error?: string | null;
  fallback: RefObject<HTMLElement | null>;
  onConfirm(): void;
  onClose(): void;
}) {
  const { t } = useTranslation('datasources');
  const opener = useRef<Element | null>(null);
  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent
        closeLabel={t('common:close')}
        data-slot="data-source-confirm"
        className="bg-card"
        onOpenAutoFocus={() => {
          opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // Whoever confirmed may have put the focus somewhere already (a form that opened).
          if (document.activeElement && document.activeElement !== document.body) return;
          const back = opener.current;
          if (back instanceof HTMLElement && back.isConnected) back.focus();
          else fallback.current?.focus();
        }}
      >
        <DialogHeader className="px-6 sm:ps-0">
          <DialogTitle className="leading-snug wrap-anywhere">{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        {children}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? undefined : onClose())}
          >
            {t('editor.cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? undefined : onConfirm())}
          >
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
