// What the one status of a place says besides the camera's state: the code that was found, or how
// a picture or a code went wrong. Each message is a new one, so the same one twice is said twice.
import { useTranslation } from '@erp/i18n';
import { useState } from 'react';
import { FoundSentence } from './CodeField.tsx';
import type { PictureState } from './ScanDialog.tsx';

export type Message = { code: string } | { problem: PictureState };
export type Said = Message & { count: number };

export function useSaid() {
  const [said, setSaid] = useState<Said | null>(null);
  return {
    said,
    say: (message: Message) => setSaid((last) => ({ ...message, count: (last?.count ?? 0) + 1 })),
    clear: () => setSaid(null),
    /** Takes an old failure away; a found code and a reading that goes on stay. */
    clearFailure: () =>
      setSaid((last) =>
        last && 'problem' in last && last.problem !== 'readingPicture' ? null : last,
      ),
  };
}

export function SaidSentence({ said }: { said: Said }) {
  const { t } = useTranslation('common');
  if ('code' in said) return <FoundSentence code={said.code} />;
  return <span>{t(`codeReader.${said.problem}`)}</span>;
}
