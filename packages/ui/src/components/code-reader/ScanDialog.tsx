// The dialog with the picture of the camera. What the camera does is in `camera.ts`, when a code
// counts is in `confirm.ts` and `counting.ts`; here are the sentences, the buttons and the order at
// a found code: first the camera off, then the dialog closed, then the caller. A chosen picture ends
// the camera.
import { useTranslation } from '@erp/i18n';
import { XIcon } from 'lucide-react';
import { type CSSProperties, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { CodeField } from './CodeField.tsx';
import { type Camera, type CameraView, createCamera } from './camera.ts';
import { createCounting } from './counting.ts';
import { openDetector, WAYS } from './open-detector.ts';
import { PictureButton } from './PictureButton.tsx';
import { usePictureReading } from './picture-reading.ts';
import { createRefusals } from './refused.ts';
import { SaidSentence, useSaid } from './said.tsx';
import { TARGET } from './target.ts';
import type { CodeFormat, CodeOrigin, FoundCode } from './types.ts';
import { contentOf } from './wanted.ts';

/** How a chosen picture, or a code of it or of the camera, stands; `CameraState` is the camera's. */
export type PictureState =
  | 'readingPicture'
  | 'noCode'
  | 'tooLarge'
  | 'wrongFile'
  | 'tooLong'
  | 'unusable'
  | 'readerFailed';

interface ScanProps {
  open: boolean;
  label: string;
  formats: readonly CodeFormat[];
  continuous: boolean;
  /** Plays the short sound. */
  onSound(): void;
  onCode(text: string, format: CodeOrigin): void;
  /** Closes the dialog, with the code when one ended it. */
  onClose(code?: string, format?: CodeOrigin): void;
}

export function ScanDialog({ onClosed, ...scan }: ScanProps & { onClosed(): void }) {
  const { t } = useTranslation('common');
  const content = useRef<HTMLDivElement>(null);
  return (
    // In the same step, as after a code: nothing can be typed in a dialog that is being closed.
    <Dialog open={scan.open} onOpenChange={(open) => !open && flushSync(() => scan.onClose())}>
      <DialogContent
        ref={content}
        showCloseButton={false}
        className="overflow-y-auto"
        style={dialogStyle(scan.open)}
        onOpenAutoFocus={(event) => {
          // The dialog itself, not its field: that would open the phone's keyboard over the camera.
          event.preventDefault();
          content.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader style={{ paddingInline: '2rem' }}>
          <DialogTitle>{t('codeReader.title')}</DialogTitle>
          <DialogDescription>{t('codeReader.aim')}</DialogDescription>
        </DialogHeader>
        <Scan {...scan} />
        {/* Last, so the field comes first by keyboard. Its own: the dialog's is 16 pixels high. */}
        <DialogClose asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="absolute end-2"
            style={{ ...TARGET, minInlineSize: TARGET.minBlockSize, insetBlockStart: '0.5rem' }}
          >
            <XIcon />
            <span className="sr-only">{t('close')}</span>
          </Button>
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

/**
 * At the top of the window, not in its middle: the phone's keyboard covers the lower part, and the
 * field and the close button must stay in sight. Nothing zooms for who asked for no motion, and it
 * closes at once for everybody: a dialog that fades keeps the focus for that time, so its field
 * would take the first signs of a hand scanner's next code, and the page only the rest.
 */
function dialogStyle(open: boolean): CSSProperties {
  const still = !open || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return {
    maxBlockSize: 'calc(100dvh - 2rem)',
    insetBlockStart: '1rem',
    ...({ '--tw-translate-y': '0' } as CSSProperties),
    ...(still ? { animation: 'none' } : {}),
  };
}

const CLOSED: CameraView = { state: 'off', ready: false, torch: null, canChange: false };
/** The camera goes by `open` and not by the unmounting, which comes a drawing later. */
function Scan({ open, label, formats, continuous, onSound, onCode, onClose }: ScanProps) {
  const { t } = useTranslation('common');
  const video = useRef<HTMLVideoElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const camera = useRef<Camera | null>(null);
  const buttons = useRef<HTMLDivElement>(null);
  /** The formats the reader of the frames was opened for. */
  const openedFor = useRef('');
  /** The button that had the focus last. */
  const held = useRef<Element | null>(null);
  const [view, setView] = useState(CLOSED);
  const { said, say, clear, clearFailure } = useSaid();
  const picture = usePictureReading(formats, (result) => {
    if (result.ok) take(result.code.text, result.code.format);
    else say({ problem: result.problem });
  });

  function take(text: string, format: CodeOrigin) {
    // Closed, and still on the page: it takes nothing any more.
    if (!open) return;
    picture.cancel();
    if (format !== 'typed') onSound();
    if (continuous) {
      camera.current?.extend();
      say({ code: text });
    } else {
      camera.current?.letGo();
      // Closed before the caller hears of the code, so that it may move the focus.
      flushSync(() => onClose(text, format));
    }
    onCode(text, format);
  }

  function startCamera() {
    picture.cancel();
    // The button goes away, but the field would open a phone's keyboard over the camera, so the
    // dialog itself takes the focus, as at its opening.
    held.current = null;
    camera.current?.start();
  }

  const openReader = useEffectEvent((signal: AbortSignal) => {
    openedFor.current = contentOf(formats);
    return openDetector(formats, WAYS, { signal });
  });
  /** Those of the reader too: it is opened anew in the step in which they change. */
  const wanted = useEffectEvent(() => formats);
  const takeRead = useEffectEvent((code: FoundCode) => take(code.text, code.format));
  const sayRead = useEffectEvent(say);
  const clearSaid = useEffectEvent(clear);
  const endReading = useEffectEvent(picture.cancel);

  // A layout effect: its cleanup runs in the same step in which the dialog closes or goes away.
  useLayoutEffect(() => {
    if (!open || !video.current) return;
    const counting = createCounting();
    const refusals = createRefusals();
    const mine = createCamera({
      video: video.current,
      openDetector: (signal) => openReader(signal),
      onNothing: (at) => counting.judge([], at, wanted()),
      onBreak: () => counting.forget(),
      onCodes(codes, at) {
        const refusal = refusals.judge(codes, at);
        const code = counting.judge(codes, at, wanted());
        if (!code) {
          if (refusal) sayRead({ problem: refusal });
          return;
        }
        refusals.forget();
        try {
          takeRead(code);
        } catch (error) {
          // The caller's own exception, reported as one from the field is; the camera goes on.
          reportError(error);
        }
      },
      onView(next) {
        setView(next);
        if (next.state === 'on') return;
        // The sentence of a new state takes the place of the last message, so a code that cannot be
        // used and is still in view when the camera looks again is said anew.
        refusals.forget();
        clearSaid();
      },
    });
    camera.current = mine;
    mine.start();
    return () => {
      endReading();
      mine.letGo();
      camera.current = null;
    };
  }, [open]);

  // After the start above, which has the new formats already. The camera itself is not asked for
  // again, and what counted stays known.
  useLayoutEffect(() => {
    if (openedFor.current !== contentOf(formats)) camera.current?.reopen();
  });

  useLayoutEffect(() => {
    const row = buttons.current;
    const hold = (event: FocusEvent) => {
      held.current = event.target as Element;
    };
    row?.addEventListener('focusin', hold);
    return () => row?.removeEventListener('focusin', hold);
  }, []);

  // A button that goes away takes the focus with it: it goes to the field.
  useLayoutEffect(() => {
    const button = held.current;
    if (!open || !button || button.isConnected) return;
    held.current = null;
    const at = document.activeElement;
    if (!at || at === document.body || at === button) field.current?.focus();
  });

  const { state } = view;
  // A camera that is off has `again` and no empty box.
  const off = open && state === 'off';
  const withPicture = !off && (state === 'off' || state === 'opening' || state === 'on');
  return (
    <>
      <div className="grid gap-2">
        <CodeField
          label={label}
          inputRef={field}
          onRefused={() => {
            picture.cancel();
            clear();
          }}
          onTake={(text) => take(text, 'typed')}
        />
      </div>
      <div
        aria-hidden="true"
        data-slot="code-reader-picture"
        className="relative overflow-hidden rounded-md bg-muted"
        style={{ display: withPicture ? undefined : 'none' }}
      >
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          className="w-full"
          style={{ aspectRatio: '4 / 3', maxBlockSize: '45dvh', objectFit: 'cover' }}
        />
        {state === 'on' && (
          <div
            data-slot="code-reader-frame"
            className="absolute rounded-md"
            style={{
              insetInline: '12%',
              insetBlock: '20%',
              border: '2px solid var(--background)',
              boxShadow: '0 0 0 100vmax var(--overlay)',
            }}
          />
        )}
      </div>
      <p role="status" className="text-sm">
        {said ? <SaidSentence key={said.count} said={said} /> : <StateSentence {...view} />}
      </p>
      <div ref={buttons} className="flex flex-wrap gap-2">
        {view.torch !== null && (
          <Button
            type="button"
            variant="outline"
            style={TARGET}
            onClick={() => camera.current?.setTorch(!view.torch)}
          >
            {t(view.torch ? 'codeReader.torchOff' : 'codeReader.torchOn')}
          </Button>
        )}
        {view.canChange && (
          <Button
            type="button"
            variant="outline"
            style={TARGET}
            onClick={() => camera.current?.change()}
          >
            {t('codeReader.changeCamera')}
          </Button>
        )}
        {(off || (!withPicture && state !== 'noCamera')) && (
          <Button type="button" style={TARGET} onClick={startCamera}>
            {t('codeReader.again')}
          </Button>
        )}
        {state !== 'readerFailed' && (
          <PictureButton
            onPress={() => {
              camera.current?.letGo();
              clearFailure();
            }}
            onFile={(file) => {
              say({ problem: 'readingPicture' });
              picture.read(file);
            }}
          />
        )}
      </div>
    </>
  );
}

function StateSentence({ state, ready }: CameraView) {
  const { t } = useTranslation('common');
  if (state === 'off') return null;
  if (state === 'on') return ready ? null : t('codeReader.preparing');
  return t(`codeReader.${state}`);
}
