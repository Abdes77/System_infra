// The dialog with the picture of the camera. What the camera does is in `camera.ts`, when a code
// counts is in `confirm.ts`; here are the sentences, the buttons and the order at a found code:
// first the camera off, then the dialog closed, then the caller.
import { useTranslation } from '@erp/i18n';
import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { CodeField, FoundSentence } from './CodeField.tsx';
import { type Camera, type CameraState, type CameraView, createCamera } from './camera.ts';
import { createConfirm } from './confirm.ts';
import { openDetector } from './open-detector.ts';
import type { CodeFormat, CodeOrigin, FoundCode } from './types.ts';

interface ScanProps {
  open: boolean;
  label: string;
  formats: readonly CodeFormat[];
  continuous: boolean;
  /** Plays the short sound. */
  onSound(): void;
  onCode(text: string, format: CodeOrigin): void;
  /** Closes the dialog, with the code when one ended it. */
  onClose(code?: string): void;
}

export function ScanDialog({ onClosed, ...scan }: ScanProps & { onClosed(): void }) {
  const { t } = useTranslation('common');
  const content = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={scan.open} onOpenChange={(open) => !open && scan.onClose()}>
      <DialogContent
        ref={content}
        closeLabel={t('close')}
        className="overflow-y-auto"
        style={{ maxBlockSize: 'calc(100dvh - 2rem)' }}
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
        <DialogHeader>
          <DialogTitle>{t('codeReader.title')}</DialogTitle>
          <DialogDescription>{t('codeReader.aim')}</DialogDescription>
        </DialogHeader>
        <Scan {...scan} />
      </DialogContent>
    </Dialog>
  );
}

const CLOSED: CameraView = { state: 'off', ready: false, torch: null, canChange: false };
/** The states with the camera's picture; every other one is a sentence. */
const WITH_PICTURE: ReadonlySet<CameraState> = new Set(['off', 'opening', 'on']);

/** Drawn on while the dialog fades out, so the camera goes by `open` and not by the unmounting. */
function Scan({ open, label, formats, continuous, onSound, onCode, onClose }: ScanProps) {
  const { t } = useTranslation('common');
  const video = useRef<HTMLVideoElement>(null);
  const camera = useRef<Camera | null>(null);
  const [view, setView] = useState(CLOSED);
  const [found, setFound] = useState<{ code: string; count: number } | null>(null);

  function take(text: string, format: CodeOrigin) {
    if (format !== 'typed') onSound();
    if (continuous) {
      camera.current?.extend();
      setFound((last) => ({ code: text, count: (last?.count ?? 0) + 1 }));
    } else {
      camera.current?.letGo();
      // Closed before the caller hears of the code, so that it may move the focus.
      flushSync(() => onClose(text));
    }
    onCode(text, format);
  }

  const openReader = useEffectEvent(() => openDetector(formats));
  const takeRead = useEffectEvent((code: FoundCode) => take(code.text, code.format));

  // A layout effect: its cleanup runs in the same step in which the dialog closes or goes away.
  useLayoutEffect(() => {
    if (!open || !video.current) return;
    const confirm = createConfirm();
    const mine = createCamera({
      video: video.current,
      openDetector: () => openReader(),
      onCodes(codes, at) {
        const code = confirm(codes, at);
        if (!code) return;
        try {
          takeRead(code);
        } catch (error) {
          // The caller's own exception, reported as one from the field is; the camera goes on.
          reportError(error);
        }
      },
      onView(next) {
        setView(next);
        // The sentence of a new state takes the place of the last code.
        if (next.state !== 'on') setFound(null);
      },
    });
    camera.current = mine;
    mine.start();
    return () => {
      mine.letGo();
      camera.current = null;
    };
  }, [open]);

  const { state } = view;
  const withPicture = WITH_PICTURE.has(state);
  return (
    <>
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
        {found ? (
          <FoundSentence key={found.count} code={found.code} />
        ) : (
          <StateSentence {...view} />
        )}
      </p>
      <div className="grid gap-2">
        <CodeField
          label={label}
          onRefused={() => setFound(null)}
          onTake={(text) => take(text, 'typed')}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        {view.torch !== null && (
          <Button
            type="button"
            variant="outline"
            onClick={() => camera.current?.setTorch(!view.torch)}
          >
            {t(view.torch ? 'codeReader.torchOff' : 'codeReader.torchOn')}
          </Button>
        )}
        {view.canChange && (
          <Button type="button" variant="outline" onClick={() => camera.current?.change()}>
            {t('codeReader.changeCamera')}
          </Button>
        )}
        {!withPicture && state !== 'noCamera' && (
          <Button type="button" onClick={() => camera.current?.start()}>
            {t('codeReader.again')}
          </Button>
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
