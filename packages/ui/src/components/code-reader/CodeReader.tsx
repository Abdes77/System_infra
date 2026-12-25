// The reader of codes: a field to type in, which a hand scanner uses too, the camera, and a picture
// from the files. Imported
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
import { CodeField } from './CodeField.tsx';
import { SUPPORTED_FORMATS } from './formats.ts';
import { PictureButton } from './PictureButton.tsx';
import { usePictureReading } from './picture-reading.ts';
import { ScanDialog } from './ScanDialog.tsx';
import { SaidSentence, useSaid } from './said.tsx';
import { prepareSound, type Sound } from './sound.ts';
import { TARGET } from './target.ts';
import type { CodeOrigin, CodeReaderProps } from './types.ts';

export function CodeReader({
  label,
  onCode,
  formats = SUPPORTED_FORMATS,
  continuous = false,
}: CodeReaderProps) {
  const { t } = useTranslation('common');
  const scanButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const sound = useRef<Sound | null>(null);
  /** What the dialog closed with: said when it is gone, for until then nobody hears this place. */
  const unsaid = useRef<string | null>(null);
  /** A code was typed in the dialog: the focus goes to the field, not to the button. */
  const typed = useRef(false);
  const [scanning, setScanning] = useState(false);
  const { said, say, clear, clearFailure } = useSaid();
  const picture = usePictureReading(formats, (result) => {
    if (!result.ok) return say({ problem: result.problem });
    say({ code: result.code.text });
    onCode(result.code.text, result.code.format);
  });

  function endSound() {
    sound.current?.end();
    sound.current = null;
  }
  useEffect(() => () => sound.current?.end(), []);

  function openDialog() {
    picture.cancel();
    // A found code stays; a reading that was just ended has no sentence any more.
    if (said && 'problem' in said) clear();
    typed.current = false;
    endSound();
    sound.current = prepareSound();
    setScanning(true);
  }

  function closeDialog(code?: string, format?: CodeOrigin) {
    if (code !== undefined) unsaid.current = code;
    typed.current = format === 'typed';
    endSound();
    setScanning(false);
  }

  /** The dialog is off the page. */
  function onClosed() {
    // The caller may have put the focus elsewhere when it got the code: that stands.
    const at = document.activeElement;
    // After a typed code the field: a hand scanner ends its next code with Enter, which would
    // press the button.
    if (!at || at === document.body) (typed.current ? field : scanButton).current?.focus();
    if (unsaid.current !== null) say({ code: unsaid.current });
    unsaid.current = null;
  }

  return (
    <div data-slot="code-reader" className="grid gap-2">
      <CodeField
        label={label}
        inputRef={field}
        onRefused={() => {
          picture.cancel();
          clear();
        }}
        onTake={(text) => {
          picture.cancel();
          say({ code: text });
          onCode(text, 'typed');
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          ref={scanButton}
          type="button"
          variant="outline"
          style={TARGET}
          onClick={openDialog}
        >
          {t('codeReader.scan')}
        </Button>
        <PictureButton
          onPress={clearFailure}
          onFile={(file) => {
            say({ problem: 'readingPicture' });
            picture.read(file);
          }}
        />
      </div>
      <p role="status" className="text-sm">
        {said && <SaidSentence key={said.count} said={said} />}
      </p>
      <ScanDialog
        open={scanning}
        label={label}
        formats={formats}
        continuous={continuous}
        onSound={() => sound.current?.play()}
        onCode={(text, format) => {
          // Now, not only in `onClosed`, which a timer calls: the next scan may have begun by then.
          if (typed.current) field.current?.focus();
          onCode(text, format);
        }}
        onClose={closeDialog}
        onClosed={onClosed}
      />
    </div>
  );
}
