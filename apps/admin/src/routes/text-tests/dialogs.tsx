// The two dialogs of a test's row: start it, or stop it with a reason. A refusal is said inside the
// dialog, which stays open; after `changed_since` the list can be loaded again. Dismissing it gives the
// focus back to the button that opened the dialog.
import type { ExperimentRow } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from '@erp/ui';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../api';
import { sameSession } from '../../staff-session';
import { reasonOf, refusalText } from './refusal';

/** The test as the staff member saw it when they pressed the button: its `rev` goes along. */
export type Move = { kind: 'start' | 'stop'; test: ExperimentRow; opener: HTMLElement };

export function MoveDialog({
  move,
  onClose,
  onDone,
  onReload,
}: {
  move: Move;
  /** The dialog was dismissed. */
  onClose: () => void;
  onDone: (kind: Move['kind']) => Promise<void>;
  onReload: () => Promise<void>;
}) {
  const { t } = useTranslation('admin');
  const { kind, test } = move;
  const [reason, setReason] = useState('');
  const [wrong, setWrong] = useState(false);
  // After a move the page's notice takes the focus, not the button that opened the dialog.
  const done = useRef(false);
  const change = useMutation({
    mutationFn: () => {
      const ref = { testId: test.id, rev: test.rev };
      return kind === 'start'
        ? api.experiments.start(ref)
        : api.experiments.stop({ ...ref, reason: reason.trim() });
    },
    onMutate: sameSession,
    onSuccess: async (_answer, _input, isMine) => {
      if (!isMine()) return;
      done.current = true;
      await onDone(kind);
    },
  });
  const confirm = () => {
    if (change.isPending) return;
    const length = [...reason.trim()].length;
    if (kind === 'stop' && (length < 3 || length > 500)) {
      setWrong(true);
      document.getElementById('stop-reason')?.focus();
      return;
    }
    change.mutate();
  };
  const stale = reasonOf(change.error) === 'changed_since';

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        closeLabel={t('common:close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!done.current && move.opener.isConnected) move.opener.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(`textTests.${kind}.title`, { name: test.name })}</DialogTitle>
          <DialogDescription>{t(`textTests.${kind}.description`)}</DialogDescription>
        </DialogHeader>
        {kind === 'stop' ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="stop-reason">{t('textTests.stop.reason')}</Label>
            <Textarea
              id="stop-reason"
              value={reason}
              aria-invalid={wrong || undefined}
              aria-describedby="stop-reason-help"
              onChange={(e) => {
                setReason(e.target.value);
                setWrong(false);
              }}
            />
            <p
              id="stop-reason-help"
              role={wrong ? 'alert' : undefined}
              className={`m-0 text-sm ${wrong ? 'text-destructive' : 'text-muted-foreground'}`}
            >
              {t('textTests.stop.reasonHelp')}
            </p>
          </div>
        ) : null}
        {change.isError ? (
          <p role="alert" className="m-0 text-sm text-destructive">
            {refusalText(t, change.error)}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          {stale ? (
            <Button variant="outline" onClick={() => void onReload()}>
              {t('textTests.loadAgain')}
            </Button>
          ) : null}
          <Button
            aria-disabled={change.isPending || undefined}
            aria-busy={change.isPending}
            variant={kind === 'stop' ? 'destructive' : 'default'}
            onClick={confirm}
          >
            {t(`textTests.${kind}.confirm`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
