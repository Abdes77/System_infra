// Which parts of the text of an input field the user typed (track TAS1, Q46.40; docs/design/
// part-46.md D6). The server saves without asking only what stands in such a part, so the rule is
// one way: when it cannot be said that a character was typed, it was not.
//
// The field tells every change: `before` and `after` are its text, `start` where the replaced text
// starts (the selection start before the change; during a composition, where the composed text
// starts), `data` what was put in. For a paste or a drop, `data` is the plain text of the event's
// `dataTransfer` when `data` itself is null: without it, all from `start` on counts as not typed.
// The caller sends the text of `snapshot`, not the field's own value.

/** The most characters (UTF-16 units) that one change may add and still count as typed. */
export const TYPED_INSERT_MAX = 30;
/** The most ranges of a turn; with more, there are none. */
const RANGES_MAX = 200;

export interface TypedInput {
  inputType: string;
  data: string | null;
  before: string;
  after: string;
  start: number;
}

export interface TypedParts {
  input(e: TypedInput): void;
  /** Marks text heard by the microphone (TAS3), already in the field, as typed. */
  spoken(from: number, to: number): void;
  snapshot(): { text: string; typed: { from: number; to: number }[]; spokenPart: boolean };
  /** A new field content, none of it typed. */
  reset(text?: string): void;
}

/** One way a change may have happened: `[from, to)` of the old text became `length` new units. */
interface Edit {
  from: number;
  to: number;
  length: number;
}

const COUNTED = new Set(['insertText', 'insertCompositionText']);

const happened = (before: string, after: string, { from, to, length }: Edit): boolean =>
  from >= 0 &&
  to >= from &&
  to <= before.length &&
  length >= 0 &&
  after.length === before.length - (to - from) + length &&
  after.startsWith(before.slice(0, from)) &&
  after.endsWith(before.slice(to));

const flagsOf = (flags: readonly boolean[], { from, to, length }: Edit): boolean[] => [
  ...flags.slice(0, from),
  ...new Array<boolean>(length).fill(false),
  ...flags.slice(to),
];

/**
 * The edits the event may stand for; none when the text differs from what the event says, and none
 * for undo and redo: they say no place, and what they bring back may look like what they take away.
 */
function editsOf({ inputType, data, before, after, start }: TypedInput): Edit[] {
  const grown = after.length - before.length;
  let edits: Edit[] = [];
  if (inputType.startsWith('insert') && inputType !== 'insertFromAutofill') {
    const lineBreak = inputType === 'insertLineBreak' || inputType === 'insertParagraph';
    const inserted = (data ?? (lineBreak ? '\n' : null))?.replace(/\r\n?/g, '\n');
    if (inserted !== undefined) {
      const to = inserted.length - grown + start;
      if (after.slice(start, start + inserted.length) === inserted) {
        edits = [{ from: start, to, length: inserted.length }];
      }
    } else if (!COUNTED.has(inputType)) {
      // What was selected is not known: it may be all from `start` on.
      edits = [{ from: start, to: before.length, length: after.length - start }];
    }
  } else if (inputType.startsWith('delete')) {
    // The selection or what follows the caret starts at `start`; what was before it ends there.
    const from = /Backward$/.test(inputType) ? [start, start + grown] : [start];
    edits = from.map((at) => ({ from: at, to: at - grown, length: 0 }));
  }
  return edits.filter((edit) => happened(before, after, edit));
}

/**
 * The marks after the change. A unit kept from the old text is typed only when it is so however the
 * change happened.
 */
function marksAfter(flags: readonly boolean[], e: TypedInput): boolean[] {
  const [first, ...others] = editsOf(e);
  if (!first) return new Array<boolean>(e.after.length).fill(false);
  const marks = flagsOf(flags, first);
  for (const other of others) {
    const also = flagsOf(flags, other);
    for (let i = 0; i < marks.length; i += 1) marks[i] = marks[i] === true && also[i] === true;
  }
  if (!COUNTED.has(e.inputType) || first.length > TYPED_INSERT_MAX) return marks;

  const { from, to, length } = first;
  const old = e.before.slice(from, to);
  const put = e.after.slice(from, from + length);
  marks.fill(true, from, from + length);
  if (e.inputType === 'insertCompositionText') {
    // A keyboard may compose a word that is in the field already, a pasted one too: what the
    // composition leaves as it was keeps its mark.
    for (let i = 0; i < Math.min(old.length, put.length) && old[i] === put[i]; i += 1) {
      if (!flags[from + i]) marks[from + i] = false;
    }
    for (let i = 1; i <= Math.min(old.length, put.length); i += 1) {
      if (old[old.length - i] !== put[put.length - i]) break;
      if (!flags[to - i]) marks[from + length - i] = false;
    }
  }
  return marks;
}

/** The marked stretches of `text`; half a character (a surrogate pair) is in none. */
function rangesOf(text: string, flags: readonly boolean[]): { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = [];
  for (let i = 0; i < text.length; ) {
    const width = (text.codePointAt(i) as number) > 0xffff ? 2 : 1;
    if (flags[i] && (width === 1 || flags[i + 1])) {
      const last = ranges.at(-1);
      if (last?.to === i) last.to = i + width;
      else ranges.push({ from: i, to: i + width });
    }
    i += width;
  }
  return ranges.length > RANGES_MAX ? [] : ranges;
}

export function createTypedParts(initial = ''): TypedParts {
  let text = '';
  let flags: boolean[] = [];
  let spokenPart = false;
  const reset = (next = ''): void => {
    text = next;
    flags = new Array<boolean>(next.length).fill(false);
    spokenPart = false;
  };
  reset(initial);

  return {
    reset,
    input(e) {
      // A change nobody told of (autofill, a script): nothing counts any more.
      if (e.before !== text) flags = new Array<boolean>(e.before.length).fill(false);
      flags = marksAfter(flags, e);
      text = e.after;
      // Nothing of the microphone can be left in an empty field.
      if (!text) spokenPart = false;
    },
    spoken(from, to) {
      const start = Math.max(0, from);
      const end = Math.min(text.length, to);
      if (!(end > start)) return;
      flags.fill(true, start, end);
      spokenPart = true;
    },
    snapshot: () => ({ text, typed: rangesOf(text, flags), spokenPart }),
  };
}
