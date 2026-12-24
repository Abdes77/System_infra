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
  const shouldBlockFn = useCallback<ShouldBlockFn>(
    // The same page keeps what is typed; the sign-in page means the session is over, and nothing
    // can be saved any more.
    ({ current, next }) =>
      latest.current && next.pathname !== current.pathname && next.pathname !== '/login',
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
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{t('settings.leave.title')}</DialogTitle>
          <DialogDescription>{t('settings.leave.text')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => blocker.reset?.()}>
            {t('settings.leave.stay')}
          </Button>
          <Button type="button" variant="destructive" onClick={() => blocker.proceed?.()}>
            {t('settings.leave.leave')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
