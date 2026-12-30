// KIP10: what counts as read and as read wrongly. The reader is given to it (`read.ts` has the real
// one), so that its rules can be tested without pictures.
import { createConfirm } from '../../../../packages/ui/src/components/code-reader/confirm.ts';
import { createTurns } from '../../../../packages/ui/src/components/code-reader/package/turns.ts';
import { acceptCode } from '../../../../packages/ui/src/components/code-reader/text.ts';
import type {
  CodeFormat,
  DetectOptions,
  FoundCode,
} from '../../../../packages/ui/src/components/code-reader/types.ts';

export interface CodePicture extends FoundCode {
  id: string;
}
export interface EmptyPicture {
  id: string;
}

/** Draws a picture and answers what is read in it, in one way or another. */
export type Show<Picture> = (picture: Picture) => (options: DetectOptions) => FoundCode[];

export interface Counts {
  /** Pictures with a code, also of a format the reader does not read. */
  codes: number;
  /** Of these, how many are read from a file. */
  read: number;
  /** Codes that are not the picture's, from the files with a code and from those without. */
  wrong: number;
  /** Of the pictures with a code, how many the first frame of a camera reads. */
  camera: number;
  /** Pictures without a code. */
  empty: number;
  /** Codes that count when a camera sees the pictures without a code standing still. */
  still: number;
  /** Per format: how many are read, of how many. */
  byFormat: Partial<Record<CodeFormat, [read: number, of: number]>>;
  /** The ids that are not read. */
  notRead: string[];
  /** What was read wrongly, and where; with what a camera frame alone gave, which `wrong` leaves out. */
  faults: string[];
}

/** The pictures of KIP10. A format that is left out of the reader stays in, as not read. */
const PLANNED: Record<CodeFormat, number> = {
  qr: 10,
  data_matrix: 10,
  code_128: 10,
  code_39: 8,
  ean_13: 8,
  ean_8: 6,
  pdf417: 8,
};
const PLANNED_EMPTY = 40;

/** Throws when these are not the pictures the target speaks of. */
export function checkPictures(codes: readonly CodePicture[], empty: readonly EmptyPicture[]) {
  for (const [format, planned] of Object.entries(PLANNED)) {
    const there = codes.filter((one) => one.format === format).length;
    if (there !== planned) throw new Error(`${there} pictures of ${format}, not ${planned}`);
  }
  const all = Object.values(PLANNED).reduce((sum, planned) => sum + planned, 0);
  if (codes.length !== all) throw new Error(`${codes.length} pictures of codes, not ${all}`);
  if (empty.length !== PLANNED_EMPTY) {
    throw new Error(`${empty.length} pictures without a code, not ${PLANNED_EMPTY}`);
  }
}

const isSame = (one: FoundCode, other: FoundCode) =>
  one.text === other.text && one.format === other.format;

/** The one a person gets, as `readPicture` of `picture.ts` chooses it. */
const handedOn = (codes: readonly FoundCode[]) =>
  codes.find((one) => acceptCode(one.text).ok) ?? codes[0];

/** `last`: the attempt after which the reader has looked in every way. */
export function countReadings<Code extends CodePicture, Empty extends EmptyPicture>(
  codes: readonly Code[],
  empty: readonly Empty[],
  show: { code: Show<Code>; empty: Show<Empty> },
  last: number,
): Counts {
  const counts: Counts = {
    codes: codes.length,
    read: 0,
    wrong: 0,
    camera: 0,
    empty: empty.length,
    still: 0,
    byFormat: {},
    notRead: [],
    faults: [],
  };
  const fault = (id: string, how: string, code: FoundCode) =>
    counts.faults.push(`${id} ${how}: ${code.format} ${JSON.stringify(code.text)}`);

  for (const picture of codes) {
    const readIn = show.code(picture);
    const isRight = (code: FoundCode | undefined) => code !== undefined && isSame(code, picture);
    const found = readIn({ kind: 'picture' });
    const ofFormat = counts.byFormat[picture.format] ?? [0, 0];
    counts.byFormat[picture.format] = ofFormat;
    ofFormat[1] += 1;
    if (isRight(handedOn(found))) {
      counts.read += 1;
      ofFormat[0] += 1;
    } else counts.notRead.push(picture.id);
    for (const code of found.filter((one) => !isRight(one))) {
      counts.wrong += 1;
      fault(picture.id, 'read wrongly', code);
    }
    const inFrame = readIn({ kind: 'camera', attempt: 0 });
    if (isRight(handedOn(inFrame))) counts.camera += 1;
    for (const code of inFrame.filter((one) => !isRight(one))) {
      fault(picture.id, 'read wrongly in a camera frame', code);
    }
  }

  for (const picture of empty) {
    const readIn = show.empty(picture);
    for (const code of readIn({ kind: 'picture' })) {
      counts.wrong += 1;
      fault(picture.id, 'has no code', code);
    }
    for (const code of standingStill(readIn, last)) {
      counts.still += 1;
      fault(picture.id, 'standing still', code);
    }
  }
  return counts;
}

const FRAME_MS = 150;

/**
 * The codes that count while a camera sees the same picture until attempt `last` was looked at, with
 * the frame in which the worker looks at it once more.
 */
export function standingStill(
  readIn: (options: DetectOptions) => FoundCode[],
  last: number,
): FoundCode[] {
  const [turns, confirm] = [createTurns(), createConfirm()];
  const counted: FoundCode[] = [];
  let attempt = turns.next();
  for (let at = 0; attempt <= last; at += FRAME_MS) {
    const codes = readIn({ kind: 'camera', attempt });
    turns.read(codes);
    const code = confirm(codes, at);
    if (code) counted.push(code);
    attempt = turns.next();
  }
  return counted;
}
