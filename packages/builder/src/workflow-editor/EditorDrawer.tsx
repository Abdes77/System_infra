// The drawer every form of a workflow's page is in: it comes from the end side, saves by its
// button only, asks before it drops changes and gives the focus back to what opened it.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from '@erp/ui';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { RefusedNote } from './RefusedNote.tsx';

export interface EditorDrawerProps {
  open: boolean;
  title: string;
  description?: string | undefined;
  /** The copy differs from what is saved: closing asks. */
  dirty: boolean;
  canSave: boolean;
  /** Said at the foot while it cannot be saved. */
  cannotSaveReason?: string | undefined;
  /** False: refused; the drawer stays with what was typed. */
  onSave(): Promise<boolean>;
  onClose(): void;
  children: ReactNode;
}

// The app's build has no class for these here (it reads the classes of `@erp/ui`).
const DRAWER = { width: 'min(480px, 100%)', maxWidth: 'none', gap: 0 } as const;
const CLEAR_OF_CLOSE = { paddingInlineEnd: 48 } as const;
const AT_THE_END = { justifyContent: 'flex-end' } as const;

export function EditorDrawer(props: EditorDrawerProps) {
  const { open, title, description, dirty, canSave, cannotSaveReason } = props;
  const { t } = useTranslation('workflowEditor');
  const reasonId = useId();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const beforeAsk = useRef<HTMLElement | null>(null);
  const discarding = useRef(false);

  useEffect(() => {
    if (!open) {
      setAsking(false);
      setSaving(false);
      setRefused(false);
    }
  }, [open]);

  function close() {
    if (saving) return;
    if (dirty) setAsking(true);
    else props.onClose();
  }

  async function save() {
    if (saving || !canSave) return;
    setSaving(true);
    setRefused(false);
    const ok = await props.onSave();
    setSaving(false);
    if (ok) props.onClose();
    else setRefused(true);
  }

  const reason = canSave ? undefined : cannotSaveReason;
  return (
    <>
      <Sheet open={open} onOpenChange={(next) => !next && close()}>
        <SheetContent
          closeLabel={t('editor.close')}
          style={DRAWER}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onEscapeKeyDown={(e) => {
            // The drawer hears the key first: with a list open (`RolePicker`) it closes only that.
            const at = e.target instanceof Element ? e.target : null;
            if (at?.getAttribute('aria-expanded') === 'true') e.preventDefault();
          }}
          onOpenAutoFocus={() => {
            discarding.current = false;
            opener.current = document.activeElement as HTMLElement | null;
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus();
          }}
        >
          {/* The sheet keeps its own slot, by which others know a drawer. */}
          <div data-slot="editor-drawer" className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="min-w-0 border-b p-6" style={CLEAR_OF_CLOSE}>
              <SheetTitle className="text-base font-bold break-words">{title}</SheetTitle>
              {description ? <SheetDescription>{description}</SheetDescription> : null}
            </div>
            <div
              data-slot="drawer-body"
              className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-6"
            >
              {refused ? <RefusedNote /> : null}
              {props.children}
            </div>
            <div className="flex flex-col gap-2 border-t p-4">
              {reason ? (
                <p id={reasonId} className="m-0 text-end text-[13px] text-destructive">
                  {reason}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2" style={AT_THE_END}>
                <Button
                  type="button"
                  variant="outline"
                  data-slot="drawer-cancel"
                  aria-disabled={saving || undefined}
                  onClick={close}
                >
                  {t('editor.cancel')}
                </Button>
                <Button
                  type="button"
                  data-slot="drawer-save"
                  aria-disabled={saving || !canSave || undefined}
                  aria-describedby={reason ? reasonId : undefined}
                  onClick={() => void save()}
                >
                  {t('editor.save')}
                </Button>
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>
      {open && asking ? (
        <Dialog open onOpenChange={(next) => !next && setAsking(false)}>
          <DialogContent
            closeLabel={t('editor.close')}
            data-slot="drawer-discard"
            onOpenAutoFocus={() => {
              beforeAsk.current = document.activeElement as HTMLElement | null;
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              // With the drawer gone too, its own opener gets the focus.
              if (!discarding.current) beforeAsk.current?.focus();
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('editor.discardTitle')}</DialogTitle>
              <DialogDescription>{t('editor.discardText')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAsking(false)}>
                {t('editor.keepEditing')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  discarding.current = true;
                  setAsking(false);
                  props.onClose();
                }}
              >
                {t('editor.discard')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
