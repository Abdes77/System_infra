// The dialog that asks before a record is deleted, with the text of a refusal in it, and the
// notice the block shows afterwards.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow } from '@erp/records/model';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Removal } from './useDelete.ts';

/** Label fields whose stored value reads as a name; an id, a key or a day does not. */
const NAMING = new Set(['text', 'longText', 'email', 'phone', 'url', 'number', 'autonumber']);

function nameOf(type: ResolvedRecordType, row: RecordRow, lang: string): string {
  const field = type.fields.find((f) => f.id === type.labelFieldId);
  const value = field && NAMING.has(field.type) ? row.values[field.id] : undefined;
  if (typeof value === 'number' || (typeof value === 'string' && value)) return String(value);
  return pickText(type.name, lang);
}

function onConnection(changed: () => void): () => void {
  window.addEventListener('online', changed);
  window.addEventListener('offline', changed);
  return () => {
    window.removeEventListener('online', changed);
    window.removeEventListener('offline', changed);
  };
}

export function DeleteDialog({
  type,
  removal,
  reread,
}: {
  type: ResolvedRecordType;
  removal: Removal;
  reread: () => void;
}) {
  const { t, i18n } = useTranslation('records');
  const { held, deleting, refusal } = removal;
  const online = useSyncExternalStore(
    onConnection,
    () => navigator.onLine,
    () => true,
  );
  const content = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  // The pressed button goes off, and the dialog holds the Tab key only while the focus is on
  // something in it that takes focus.
  useEffect(() => {
    if (deleting) content.current?.focus();
    else if (refusal) cancel.current?.focus();
  }, [deleting, refusal]);
  if (!held) return null;
  // After these a second try with the same row cannot succeed.
  const final = refusal !== null && refusal !== 'offline' && refusal !== 'other';
  const close = () => {
    if (!deleting) removal.close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        ref={content}
        showCloseButton={false}
        data-slot="detail-delete-dialog"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          removal.focusOpener();
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {t('detail.deleteTitle', { label: nameOf(type, held, i18n.language) })}
          </DialogTitle>
          <DialogDescription>{t('detail.deleteWarning')}</DialogDescription>
        </DialogHeader>
        {refusal ? (
          <p role="alert" data-slot="detail-delete-refused" className="text-sm text-destructive">
            {t(`detail.deleteRefused.${refusal}`)}
          </p>
        ) : null}
        {/* The runtime waits with a write that lost its connection and sends it again by itself. */}
        {deleting && !online ? (
          <p role="status" data-slot="detail-delete-waiting" className="text-sm">
            {t('detail.deleteWaiting')}
          </p>
        ) : null}
        <DialogFooter>
          <Button
            ref={cancel}
            type="button"
            variant="outline"
            data-slot="detail-delete-cancel"
            disabled={deleting}
            onClick={close}
          >
            {t('detail.deleteCancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            data-slot="detail-delete-confirm"
            disabled={deleting || final}
            onClick={() => void removal.confirm(type.id, reread)}
          >
            {deleting ? t('detail.deleting') : t('detail.delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** What stands in the block after the record is gone. It takes the focus the button had. */
export function Deleted({ id }: { id: string }) {
  const { t } = useTranslation('records');
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <section data-slot="detail-block" data-block-id={id}>
      <p ref={ref} role="status" tabIndex={-1} className="text-muted-foreground">
        {t('detail.deleted')}
      </p>
    </section>
  );
}
