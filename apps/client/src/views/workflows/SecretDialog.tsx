// The secret of an incoming address, the one time it can be read (autobuild/archive/TUI04/steps/TUI04S13.md). It
// holds nothing of its own: the secret is a prop from the answer that made it, and it is gone with
// this dialog. Only "I have copied it" closes it.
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
import { useId } from 'react';
import { CopyButton } from '../settings/email/common';
import { useReturnFocus } from '../settings/parts/return-focus';
import { SignatureRecipe } from './SignatureRecipe';

/** A value to take along: read-only, selected by a keyboard that reaches it, with a button. */
function Value({
  label,
  value,
  copy,
  slot,
}: {
  label: string;
  value: string;
  copy: string;
  slot: string;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label}
      </Label>
      <Textarea
        id={id}
        data-slot={slot}
        readOnly
        dir="ltr"
        rows={2}
        spellCheck={false}
        autoComplete="off"
        className="min-w-0 resize-none font-mono text-sm break-all"
        value={value}
        onFocus={(event) => event.currentTarget.select()}
      />
      <span className="max-sm:[&_button]:h-11">
        <CopyButton text={value} label={copy} />
      </span>
    </div>
  );
}

export function SecretDialog({
  url,
  secret,
  onDone,
}: {
  url: string;
  secret: string;
  onDone: () => void;
}) {
  const { t } = useTranslation('workflows');
  const focus = useReturnFocus();
  const stay = (event: Event) => event.preventDefault();
  return (
    <Dialog open>
      <DialogContent
        showCloseButton={false}
        data-secret-dialog=""
        className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden bg-card"
        onEscapeKeyDown={stay}
        onInteractOutside={stay}
        {...focus}
      >
        {/* Only this scrolls: "I have copied it", the one way out, stays in sight below it. */}
        <div
          data-slot="secret-body"
          className="-m-1 flex min-h-0 flex-col gap-4 overflow-y-auto p-1"
        >
          <DialogHeader>
            <DialogTitle>{t('addresses.secret.title')}</DialogTitle>
            <DialogDescription>{t('addresses.secret.warning')}</DialogDescription>
          </DialogHeader>
          <Value
            label={t('addresses.secret.address')}
            value={url}
            copy={t('addresses.copyAddress')}
            slot="address-value"
          />
          <Value
            label={t('addresses.secret.value')}
            value={secret}
            copy={t('addresses.secret.copy')}
            slot="secret-value"
          />
          <SignatureRecipe url={url} />
        </div>
        <DialogFooter>
          <Button type="button" data-action="copied" className="h-11 sm:h-9" onClick={onDone}>
            {t('addresses.secret.done')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
