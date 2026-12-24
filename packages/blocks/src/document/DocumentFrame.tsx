// The only place that draws HTML the server made (QU10.4): a frame that can run nothing and ask
// nothing. The final text, with the frame's own policy first, is read by `allow.ts`, and exactly
// the text that was read is drawn; anything else shows the error text. The frame has every
// restriction of `sandbox`, so its size cannot be measured: the caller gives it.
import { useTranslation } from '@erp/i18n';
import { useMemo } from 'react';
import { drawable } from './allow.ts';

export interface DocumentFrameProps {
  html: string;
  /** What a reader calls the frame. */
  title: string;
  widthPx: number;
  heightPx: number;
  /** Whether a longer document scrolls in the frame: then it is a stop of the Tab key. */
  scrolls?: boolean;
}

export function DocumentFrame({
  html,
  title,
  widthPx,
  heightPx,
  scrolls = true,
}: DocumentFrameProps) {
  const { t } = useTranslation('print');
  const text = useMemo(() => drawable(html, scrolls), [html, scrolls]);
  if (text === null) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('preview.refused')}
      </p>
    );
  }
  return (
    <iframe
      sandbox=""
      referrerPolicy="no-referrer"
      srcDoc={text}
      title={title}
      width={widthPx}
      height={heightPx}
      className="block border-0"
    />
  );
}
