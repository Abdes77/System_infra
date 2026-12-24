// The frame of a form after board 25: a drawer at the end side, 480 px wide and full width on the
// phone, with its title above, the inputs scrolling, and "Cancel" and "Save" below. It holds no
// value: the form around it does, so what was typed survives a refusal and is gone, secrets
// included, when the form is no longer drawn. Draw it only while it is open.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@erp/ui';
import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';
import { ActionButton } from './action-button';
import { type Conflict, ConflictNote } from './conflict';
import { FailedCall } from './failed-call';
import { ReadOnlyNote } from './read-only';

export function FormDrawer({
  title,
  description,
  submitLabel,
  working,
  busy = false,
  readOnly = false,
  error,
  shown,
  conflict,
  returnFocus,
  onSubmit,
  onClose,
  withoutCancel = false,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  /** The save is on its way: a second one is ignored. */
  working: boolean;
  /** Another change of this form is on its way: the save is off meanwhile. */
  busy?: boolean;
  /** The workspace is read-only: the form can be read, the save is off and says why. */
  readOnly?: boolean;
  /** Why the last save was refused, and the paths whose inputs show it themselves. */
  error?: unknown;
  shown?: ReadonlySet<string>;
  /** `useConflict` of the save: its note takes the place of the refusal. */
  conflict?: Conflict;
  /** What gets the focus back; without it, whatever held it when the drawer opened. */
  returnFocus?: RefObject<HTMLElement | null>;
  onSubmit: () => void;
  onClose: () => void;
  /** Nothing is left to give up: only the one button stands. */
  withoutCancel?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('channels');
  const [opener] = useState(() => document.activeElement);
  const form = useRef<HTMLFormElement>(null);
  const base = useId();

  // After a refusal the first input it names takes the focus.
  const refused = error !== null && error !== undefined && !working;
  useEffect(() => {
    if (refused) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [refused]);

  const clash = conflict !== undefined && conflict.state !== 'none';
  const waits = clash && conflict.state !== 'read';
  const offBecause = readOnly ? `${base}-read-only` : waits ? `${base}-conflict` : undefined;
  return (
    <Sheet open onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        closeLabel={t('common:close')}
        className="w-full gap-0 bg-card text-card-foreground sm:max-w-120"
        onCloseAutoFocus={(event) => {
          // The drawer has no trigger of its own, so the way back is ours. The opener may be gone
          // (a menu, a removed row): then the page's title.
          event.preventDefault();
          const back = [
            returnFocus?.current,
            opener,
            document.querySelector('[data-slot="setup-title"]'),
          ].find((e) => e instanceof HTMLElement && e !== document.body && e.isConnected);
          (back as HTMLElement | undefined)?.focus();
        }}
      >
        <SheetHeader className="gap-0.5 border-b px-6 py-5 pe-12">
          <SheetTitle className="text-lg font-bold">{title}</SheetTitle>
          <SheetDescription className="text-[13px]">{description}</SheetDescription>
        </SheetHeader>
        <form
          ref={form}
          noValidate
          aria-label={title}
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!working && !busy && offBecause === undefined) onSubmit();
          }}
        >
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-6">{children}</div>
          <div className="flex flex-col gap-2 px-6 pb-4 empty:hidden">
            {readOnly ? <ReadOnlyNote id={`${base}-read-only`} /> : null}
            {clash ? (
              <ConflictNote id={`${base}-conflict`} conflict={conflict} />
            ) : (
              <FailedCall error={error} shown={shown} />
            )}
          </div>
          <SheetFooter className="flex-row justify-end border-t px-6 py-4">
            {withoutCancel ? null : (
              <Button
                type="button"
                variant="outline"
                className="font-semibold max-md:h-11"
                onClick={onClose}
              >
                {t('common:cancel')}
              </Button>
            )}
            <ActionButton
              type="submit"
              working={working || busy}
              workingLabel={working ? t('saving') : undefined}
              offBecause={offBecause}
            >
              {submitLabel}
            </ActionButton>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
