// The button that opens the choice of a picture, with the browser's own input behind it. A choice
// that is cancelled needs nothing: what the press did stands.
import { useTranslation } from '@erp/i18n';
import { useRef } from 'react';
import { Button } from '../ui/button';
import { TARGET } from './target.ts';

export function PictureButton(props: { onPress(): void; onFile(file: File): void }) {
  const { t } = useTranslation('common');
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        style={TARGET}
        onClick={() => {
          props.onPress();
          input.current?.click();
        }}
      >
        {t('codeReader.choosePicture')}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Emptied, so the same file can be chosen again.
          event.target.value = '';
          if (file) props.onFile(file);
        }}
      />
    </>
  );
}
