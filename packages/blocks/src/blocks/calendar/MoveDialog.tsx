// The "Move to…" dialog of the calendar block: the keyboard way to move an entry. A date input
// for a date entry, a `datetime-local` input (wall time in the calendar's zone, the browser's)
// for a date-time entry, prefilled with the entry's start; Move hands the new place to the
// calendar, which saves it as a drop there. Escape and Cancel close it; the calendar puts the
// focus back on the entry.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { type FormEvent, useId, useState } from 'react';
import type { CalendarEntry } from './model.ts';
import { type DropTarget, inputValueOf, targetOfInput } from './move.ts';

export interface MoveDialogProps {
  entry: CalendarEntry;
  /** The entry's title as shown (or the "untitled" text). */
  title: string;
  timeZone: string;
  /** Called with the new place when Move is pressed on a valid value. */
  onMove(target: DropTarget): void;
  /** The dialog is closing (Move, Cancel, Escape). */
  onClose(): void;
  /** The dialog has closed: the caller puts the focus back. */
  onClosed(): void;
}

export default function MoveDialog(props: MoveDialogProps) {
  const { t } = useTranslation('calendar');
  const { entry } = props;
  const [value, setValue] = useState(() => inputValueOf(entry, props.timeZone));
  const inputId = useId();
  const target = targetOfInput(entry.kind, value);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!target) return;
    props.onMove(target);
    props.onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        data-slot="calendar-move-dialog"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          props.onClosed();
        }}
      >
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('dialog.title')}</DialogTitle>
            <DialogDescription>{t('dialog.description', { title: props.title })}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor={inputId}>
              {entry.kind === 'date' ? t('dialog.date') : t('dialog.dateTime')}
            </Label>
            <Input
              id={inputId}
              data-slot="calendar-move-input"
              type={entry.kind === 'date' ? 'date' : 'datetime-local'}
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              data-slot="calendar-move-cancel"
              onClick={props.onClose}
            >
              {t('dialog.cancel')}
            </Button>
            <Button type="submit" data-slot="calendar-move-submit" disabled={!target}>
              {t('dialog.move')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
