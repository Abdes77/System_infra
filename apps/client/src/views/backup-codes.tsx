// The ten backup codes, shown once, and the tick that says they are kept: the view `codes` of the
// authenticator's set-up, also shown by the account page for new codes. The codes live in the
// caller's state only. The texts are those of the set-up (`auth:secondFactor`).
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Label } from '@erp/ui';
import { type Ref, useState } from 'react';

const CODES_FILE = 'backup-codes.txt';

interface Props {
  codes: string[];
  saved: boolean;
  /** How often leaving was refused because the codes are not saved. */
  reminded: number;
  boxRef: Ref<HTMLButtonElement>;
  onSaved: (saved: boolean) => void;
  doneLabel: string;
  onDone: () => void;
}

export function KeptCodes(props: Props) {
  const { codes, saved, reminded, boxRef, onSaved, doneLabel, onDone } = props;
  const { t } = useTranslation('auth');
  return (
    <>
      <BackupCodes codes={codes} />
      <div className="flex items-center gap-2">
        <Checkbox
          id="second-factor-saved"
          ref={boxRef}
          checked={saved}
          aria-describedby={reminded > 0 && !saved ? 'second-factor-reminder' : undefined}
          onCheckedChange={(on) => onSaved(on === true)}
        />
        <Label htmlFor="second-factor-saved">{t('secondFactor.saved')}</Label>
      </div>
      {reminded > 0 && !saved ? (
        <p
          key={reminded}
          id="second-factor-reminder"
          role="alert"
          className="text-sm text-destructive"
        >
          {t('secondFactor.saveFirst')}
        </p>
      ) : null}
      <Button
        type="button"
        disabled={!saved}
        aria-describedby="second-factor-tick"
        onClick={onDone}
      >
        {doneLabel}
      </Button>
      <p id="second-factor-tick" className="text-sm text-muted-foreground">
        {t('secondFactor.tickFirst')}
      </p>
    </>
  );
}

/** A button that copies `text`, only when pressed, and says whether it worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation('auth');
  const [state, setState] = useState<'copied' | 'copyFailed' | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('copyFailed');
    }
  }
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
        {label}
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {state ? t(`secondFactor.${state}`) : ''}
      </span>
    </>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  const { t } = useTranslation('auth');
  const text = `${codes.join('\n')}\n`;
  /** A file made here, on a press; its address is taken back once the browser has begun to save it. */
  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = CODES_FILE;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }
  return (
    <div className="flex flex-col gap-3" translate="no">
      <ol
        aria-label={t('secondFactor.codesLabel')}
        className="grid grid-cols-2 gap-2 rounded-md border p-3 text-center text-sm"
      >
        {codes.map((code) => (
          <li key={code}>
            <code dir="ltr" translate="no" className="font-mono">
              {code}
            </code>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={text} label={t('secondFactor.copyCodes')} />
        <Button type="button" variant="outline" size="sm" onClick={download}>
          {t('secondFactor.download')}
        </Button>
      </div>
    </div>
  );
}
