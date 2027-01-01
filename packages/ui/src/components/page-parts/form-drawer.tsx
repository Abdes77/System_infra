// The form drawer of a page (board 25): a sheet at the end side with a head, the fields, which
// scroll, and a footer that stays in view. The page keeps what was typed and says whether something
// was (`dirty`); the drawer asks before that is lost. Every text is a prop: the app gives them from
// its catalog.
import { type FormEvent, type ReactNode, useId, useRef, useState } from 'react';
import { Alert, AlertDescription } from '../ui/alert';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '../ui/sheet';
import { useReturnFocus } from './return-focus';

export type FormDrawerTexts = {
  /** The name of the cross, of the drawer and of its question. */
  close: string;
  cancel: string;
  save: string;
  /** On the save button while the save is under way. */
  saving: string;
  /** The question before typed text is lost: its title, its sentence and its two buttons. */
  leaveTitle: string;
  leaveText: string;
  leaveKeep: string;
  leaveLeave: string;
};

export type FormDrawerProps = {
  open: boolean;
  texts: FormDrawerTexts;
  title: string;
  description?: string;
  /** Something was typed that is not saved: closing asks first. */
  dirty: boolean;
  /** The save is under way: the drawer neither closes nor submits again. */
  saving: boolean;
  /** The text of the save button; `texts.save` when left out. */
  saveLabel?: string;
  /** False when the form cannot be saved as it is; `cannotSaveReason` says why beside the button. */
  canSave?: boolean;
  cannotSaveReason?: string;
  /** No save button at all: the form cannot be saved here; the reason still stands. */
  noSave?: boolean;
  /** The text of the button that closes the drawer; `texts.cancel` when left out. */
  cancelLabel?: string;
  /**
   * The question before the drawer closes while `dirty`; the `leave…` of `texts`, which say that
   * typed text is lost, when left out.
   */
  leave?: { title: string; text: string; keep: string; leave: string };
  /** Why the save was refused, in our words; stands above the footer. */
  problem?: ReactNode;
  onSubmit: () => void;
  /** Called when the drawer may close: nothing was typed, or the person leaves it. */
  onClose: () => void;
  /** What takes the focus after the closing when what opened the drawer is gone. */
  focusElsewhere?: () => HTMLElement | null;
  children: ReactNode;
};

export function FormDrawer({
  open,
  texts,
  title,
  description,
  dirty,
  saving,
  saveLabel,
  canSave = true,
  cannotSaveReason,
  noSave = false,
  cancelLabel,
  leave,
  problem,
  onSubmit,
  onClose,
  focusElsewhere,
  children,
}: FormDrawerProps) {
  const reasonId = useId();
  const [asking, setAsking] = useState(false);
  const drawerFocus = useReturnFocus(focusElsewhere);
  // Where the person was in the drawer. The question gives the focus back there: a click outside
  // has already taken it from the page when the question opens.
  const place = useRef<HTMLElement | null>(null);
  // A drawer the page closed itself must not open again with the question.
  if (!open && asking) setAsking(false);

  const reason = canSave ? undefined : cannotSaveReason;
  const blocked = saving || !canSave;

  function close() {
    if (saving) return;
    if (dirty) setAsking(true);
    else onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    // React hands on the submit of a form in a dialog opened from here, too.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    if (!blocked) onSubmit();
  }

  return (
    <>
      <Sheet open={open} onOpenChange={(next) => (next ? undefined : close())}>
        <SheetContent
          closeLabel={texts.close}
          // The last line places the sheet's own close button: 36 px, on the line of the title.
          className="w-[min(480px,100%)] gap-0 bg-card text-card-foreground sm:max-w-[480px] [&>button]:end-6 [&>button]:flex [&>button]:size-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-md"
          {...(description === undefined ? { 'aria-describedby': undefined } : {})}
          {...drawerFocus}
          onFocus={(event) => {
            if (event.currentTarget.contains(event.target)) place.current = event.target;
          }}
        >
          <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <SheetHeader className="gap-0.5 border-b py-5 ps-6 pe-18">
              <SheetTitle className="text-lg font-bold">{title}</SheetTitle>
              {description === undefined ? null : (
                <SheetDescription className="text-[13px]">{description}</SheetDescription>
              )}
            </SheetHeader>
            <div
              data-slot="form-drawer-body"
              className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6"
            >
              {children}
            </div>
            {problem ? (
              <div className="px-6 pb-4">
                <Alert variant="destructive">
                  <AlertDescription>{problem}</AlertDescription>
                </Alert>
              </div>
            ) : null}
            <SheetFooter className="flex-row flex-wrap items-center justify-end border-t px-6 py-4">
              {reason === undefined ? null : (
                <p
                  id={reasonId}
                  className="min-w-0 flex-1 basis-40 text-[13px] text-muted-foreground"
                >
                  {reason}
                </p>
              )}
              <Button
                type="button"
                variant="outline"
                aria-disabled={saving || undefined}
                className="aria-disabled:opacity-50"
                onClick={close}
              >
                {cancelLabel ?? texts.cancel}
              </Button>
              {noSave ? null : (
                <Button
                  type="submit"
                  aria-disabled={blocked || undefined}
                  aria-describedby={reason === undefined ? undefined : reasonId}
                  className="aria-disabled:opacity-50"
                >
                  {saving ? texts.saving : (saveLabel ?? texts.save)}
                </Button>
              )}
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
      <Dialog open={open && asking} onOpenChange={setAsking}>
        <DialogContent
          closeLabel={texts.close}
          className="bg-card"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            place.current?.focus();
          }}
        >
          <DialogHeader className="px-6 sm:ps-0">
            <DialogTitle className="leading-snug">{leave?.title ?? texts.leaveTitle}</DialogTitle>
            <DialogDescription>{leave?.text ?? texts.leaveText}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col">
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {leave?.keep ?? texts.leaveKeep}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setAsking(false);
                onClose();
              }}
            >
              {leave?.leave ?? texts.leaveLeave}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
