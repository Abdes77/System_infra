// The question before a comment is deleted (QU09.6): its first words, "Cancel" and "Delete". While
// the delete runs both are off and the dialog stays; a refusal is said in it.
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
import { useEffect, useRef, useState } from 'react';
import { parseBody } from './body.ts';
import { type Names, useNameOf } from './Entry.tsx';
import type { CommentEntry } from './entries.ts';

/** Characters (code points) of the comment the question shows. */
const PREVIEW = 80;

export function DeleteDialog(props: {
  comment: CommentEntry;
  names: Names;
  /** Deletes; rejects when the server refuses, else the caller closes the dialog. */
  onDelete(): Promise<void>;
  /** Cancel or Escape. */
  onClose(): void;
  /** The dialog has closed: the caller puts the focus. */
  onClosed(): void;
}) {
  const { t } = useTranslation('records');
  const [running, setRunning] = useState(false);
  const [refused, setRefused] = useState<'forbidden' | 'other' | null>(null);
  const { comment, names } = props;
  const nameOf = useNameOf(names);
  // As the list shows it: a mention by its name, never by an id.
  const shown = parseBody(comment.body).map((part) => {
    if (part.t === 'text') return part.text;
    if (part.t !== 'mention') return part.href;
    return `@${nameOf(part.id, comment.mentions.find((m) => m.id === part.id)?.name)}`;
  });
  const text = [...shown.join('')];
  const preview = text.slice(0, PREVIEW).join('') + (text.length > PREVIEW ? '\u2026' : '');

  // A button that is off loses the focus in a browser: after a refusal it is put back.
  const confirm = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!refused) return;
    const now = document.activeElement;
    if (!now || now === document.body) confirm.current?.focus();
  }, [refused]);

  const run = () => {
    setRunning(true);
    setRefused(null);
    props.onDelete().catch((error: unknown) => {
      setRunning(false);
      setRefused(
        (error as { code?: unknown } | null)?.code === 'FORBIDDEN' ? 'forbidden' : 'other',
      );
    });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !running) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-slot="timeline-delete-dialog"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          props.onClosed();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('timeline.delete.title')}</DialogTitle>
          <DialogDescription dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {preview}
          </DialogDescription>
        </DialogHeader>
        {refused ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`timeline.delete.${refused}`)}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={running} onClick={props.onClose}>
            {t('timeline.compose.cancel')}
          </Button>
          <Button
            ref={confirm}
            type="button"
            variant="destructive"
            disabled={running}
            onClick={run}
          >
            {t('timeline.actions.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
