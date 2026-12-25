// The reader of codes: a field to type in, which a hand scanner uses too, and the camera. Imported
// only as `@erp/ui/code-reader`, by a screen that loads it when it is opened.
//
// Rule of this folder: every class name used here is already used elsewhere in `packages/ui/src`.
// The client and the admin app scan this folder for class names although no start page draws it, so
// a class of its own would add bytes to both stylesheets for everyone. Any word counts, also one of
// a comment or a variable's name (`apps/client/test/code-reader-bytes.test.ts` names it). What the
// present classes cannot do is an inline style with logical properties and design tokens.
import { useTranslation } from '@erp/i18n';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../ui/button';
import { CodeField, FoundSentence } from './CodeField.tsx';
import { SUPPORTED_FORMATS } from './formats.ts';
import { ScanDialog } from './ScanDialog.tsx';
import { prepareSound, type Sound } from './sound.ts';
import type { CodeReaderProps } from './types.ts';

export function CodeReader({
  label,
  onCode,
  formats = SUPPORTED_FORMATS,
  continuous = false,
}: CodeReaderProps) {
  const { t } = useTranslation('common');
  const scanButton = useRef<HTMLButtonElement>(null);
  const sound = useRef<Sound | null>(null);
  /** What the dialog closed with: said when it is gone, for until then nobody hears this place. */
  const unsaid = useRef<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [found, setFound] = useState<{ code: string; count: number } | null>(null);

  const say = (code: string) => setFound((last) => ({ code, count: (last?.count ?? 0) + 1 }));

  function endSound() {
    sound.current?.end();
    sound.current = null;
  }
  useEffect(() => () => sound.current?.end(), []);

  function openDialog() {
    endSound();
    sound.current = prepareSound();
    setScanning(true);
  }

  function closeDialog(code?: string) {
    if (code !== undefined) unsaid.current = code;
    endSound();
    setScanning(false);
  }

  /** The dialog is off the page. */
  function onClosed() {
    // The caller may have put the focus elsewhere when it got the code: that stands.
    const at = document.activeElement;
    if (!at || at === document.body) scanButton.current?.focus();
    if (unsaid.current !== null) say(unsaid.current);
    unsaid.current = null;
  }

  return (
    <div data-slot="code-reader" className="grid gap-2">
      <CodeField
        label={label}
        onRefused={() => setFound(null)}
        onTake={(text) => {
          say(text);
          onCode(text, 'typed');
        }}
      />
      <div className="flex gap-2">
        <Button ref={scanButton} type="button" variant="outline" onClick={openDialog}>
          {t('codeReader.scan')}
        </Button>
      </div>
      <p role="status" className="text-sm">
        {/* A new element per code, so the same code twice is said twice. */}
        {found && <FoundSentence key={found.count} code={found.code} />}
      </p>
      <ScanDialog
        open={scanning}
        label={label}
        formats={formats}
        continuous={continuous}
        onSound={() => sound.current?.play()}
        onCode={onCode}
        onClose={closeDialog}
        onClosed={onClosed}
      />
    </div>
  );
}
