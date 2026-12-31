// Leaving with unsaved changes asks first (QU17.22): the app's own navigation shows a dialog, the
// tab (closing, reloading) the browser's own question. Nothing asks when nothing changed.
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
import { type ShouldBlockFn, useBlocker } from '@tanstack/react-router';
import { useCallback, useRef } from 'react';

export function LeaveGuard({ dirty }: { dirty: boolean }) {
  const { t } = useTranslation('meetings');
  const latest = useRef(dirty);
  latest.current = dirty;
  /** Where the keyboard was when the question came: "Stay" goes back there. */
  const before = useRef<HTMLElement | null>(null);
  const shouldBlockFn = useCallback<ShouldBlockFn>(
    // The same page keeps what is typed; the sign-in page means the session is over, and nothing
    // can be saved any more.
    ({ current, next }) => {
      const ask =
        latest.current && next.pathname !== current.pathname && next.pathname !== '/login';
      if (ask) before.current = document.activeElement as HTMLElement | null;
      return ask;
    },
    [],
  );
  const enableBeforeUnload = useCallback(() => latest.current, []);
  const blocker = useBlocker({ shouldBlockFn, enableBeforeUnload, withResolver: true });
  return (
    <Dialog
      open={blocker.status === 'blocked'}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          before.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('settings.leave.title')}</DialogTitle>
          <DialogDescription>{t('settings.leave.text')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="max-md:h-11"
            onClick={() => blocker.reset?.()}
          >
            {t('settings.leave.stay')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            className="max-md:h-11"
            onClick={() => blocker.proceed?.()}
          >
            {t('settings.leave.leave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
