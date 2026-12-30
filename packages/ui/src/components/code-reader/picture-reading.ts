// The reading of a chosen picture, one at a time. What ends it (closing, unmounting, another
// picture, the camera, a typed code) takes its token away: a late answer goes nowhere.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { openDetector, WAYS } from './open-detector.ts';
import { readPicture } from './picture.ts';
import { refusalOf } from './refused.ts';
import type { PictureState } from './ScanDialog.tsx';
import { acceptCode } from './text.ts';
import type { CodeDetector, CodeFormat, FoundCode } from './types.ts';
import { contentOf } from './wanted.ts';

export type PictureAnswer =
  | { ok: true; code: FoundCode }
  | { ok: false; problem: Exclude<PictureState, 'readingPicture'> };

interface Run {
  /** Aborted when nobody wants the answer any more: also a way that is only being opened ends. */
  over: AbortController;
  detector?: CodeDetector;
  /** Reads the same picture again, for other formats. */
  again(formats: readonly CodeFormat[]): void;
  /** What it reads for. */
  wanted: string;
}

async function answerOf(file: Blob, detector: CodeDetector): Promise<PictureAnswer> {
  const read = await readPicture(file, detector);
  if (!read.ok) return { ok: false, problem: read.reason };
  const judged = acceptCode(read.code.text);
  if (judged.ok) return { ok: true, code: read.code };
  return { ok: false, problem: refusalOf(judged.reason) ?? 'noCode' };
}

function createReading() {
  let run: Run | null = null;

  function cancel() {
    const last = run;
    run = null;
    last?.over.abort();
    last?.detector?.close();
  }

  async function read(
    file: Blob,
    formats: readonly CodeFormat[],
    answer: (result: PictureAnswer) => void,
  ) {
    cancel();
    const mine: Run = {
      over: new AbortController(),
      again: (others) => void read(file, others, answer),
      wanted: contentOf(formats),
    };
    run = mine;
    let result: PictureAnswer;
    try {
      const detector = await openDetector(formats, WAYS, { signal: mine.over.signal });
      // Opened and given up in the same moment.
      if (run !== mine) {
        detector.close();
        return;
      }
      mine.detector = detector;
      result = await answerOf(file, detector);
    } catch {
      // The reader itself failed, which is not "no code".
      result = { ok: false, problem: 'readerFailed' };
    }
    if (run !== mine) return;
    cancel();
    try {
      answer(result);
    } catch (error) {
      // The caller's own exception, reported as one from the field is.
      reportError(error);
    }
  }

  /** Other formats are wanted: a code of the old ones must not come any more. */
  function renew(formats: readonly CodeFormat[]) {
    if (run && run.wanted !== contentOf(formats)) run.again(formats);
  }

  return { read, cancel, renew };
}

/** `answer` is the one of the last drawing. Unmounting ends the reading. */
export function usePictureReading(
  formats: readonly CodeFormat[],
  answer: (result: PictureAnswer) => void,
) {
  const [reading] = useState(createReading);
  const latest = useRef(answer);
  useEffect(() => {
    latest.current = answer;
  });
  useLayoutEffect(() => reading.cancel, [reading]);
  useLayoutEffect(() => reading.renew(formats));
  return {
    cancel: reading.cancel,
    read: (file: Blob) => void reading.read(file, formats, (result) => latest.current(result)),
  };
}
