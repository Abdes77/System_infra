// Which parts of the text of an input field the user typed (track TAS1, Q46.40; docs/design/
// part-46.md D6). The server saves without asking only what stands in such a part, so the rule is
// one way: when it cannot be said that a character was typed, it was not.
//
// The field tells every change: `before` and `after` are its text, `start` where the replaced text
// starts (the selection start before the change; during a composition, where the composed text
// starts), `data` what was put in. For a paste or a drop, `data` is the plain text of the event's
// `dataTransfer` when `data` itself is null: without it, all from `start` on counts as not typed.
// A deletion is read from the two texts alone, so its `start` does not matter.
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

/** What an insertion did: `[from, to)` of the old text became `length` new units. */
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

const noneOf = (text: string): boolean[] => new Array<boolean>(text.length).fill(false);

/** The insertion the event stands for; none when the text differs from what the event says. */
function insertionOf({ inputType, data, before, after, start }: TypedInput): Edit | null {
  const lineBreak = inputType === 'insertLineBreak' || inputType === 'insertParagraph';
  // An empty text of a paste or a drop says as little as none: the clipboard had no plain text.
  const told = COUNTED.has(inputType) ? data : data || (lineBreak ? '\n' : null);
  let edit: Edit;
  if (told !== null) {
    const inserted = told.replace(/\r\n?/g, '\n');
    const { length } = inserted;
    if (after.slice(start, start + length) !== inserted) return null;
    edit = { from: start, to: start + length - (after.length - before.length), length };
  } else if (!COUNTED.has(inputType)) {
    // What was selected is not known: it may be all from `start` on.
    edit = { from: start, to: before.length, length: after.length - start };
  } else return null;
  return happened(before, after, edit) ? edit : null;
}

/**
 * The marks after a deletion. Beside equal characters the texts do not say which ones went, and the
 * place an event gives is the caret, the selection or the composed text: a unit is typed only when it
 * is so wherever the deleted text stood.
 */
function marksAfterDeletion(flags: readonly boolean[], { before, after }: TypedInput): boolean[] {
  const gone = before.length - after.length;
  if (gone < 0) return noneOf(after);
  // The deleted text began at one of the places `first` to `last`.
  let last = 0;
  while (last < after.length && before[last] === after[last]) last += 1;
  let first = after.length;
  while (first > 0 && before[first - 1 + gone] === after[first - 1]) first -= 1;
  if (first > last) return noneOf(after);
  return Array.from(
    { length: after.length },
    (_, i) => (i >= last || flags[i] === true) && (i < first || flags[i + gone] === true),
  );
}

/**
 * The marks after the change. Undo and redo leave none: they say no place, and what they bring back
 * may look like what they take away.
 */
function marksAfter(flags: readonly boolean[], e: TypedInput): boolean[] {
  if (e.inputType.startsWith('delete')) return marksAfterDeletion(flags, e);
  const inserts = e.inputType.startsWith('insert') && e.inputType !== 'insertFromAutofill';
  const edit = inserts ? insertionOf(e) : null;
  if (!edit) return noneOf(e.after);
  const { from, to, length } = edit;
  const marks = [
    ...flags.slice(0, from),
    ...new Array<boolean>(length).fill(false),
    ...flags.slice(to),
  ];
  if (!COUNTED.has(e.inputType) || length > TYPED_INSERT_MAX) return marks;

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
  /** Something was spoken since the last `reset`, also when it is deleted now. */
  let everSpoken = false;
  const reset = (next = ''): void => {
    text = next;
    flags = noneOf(next);
    spokenPart = false;
    everSpoken = false;
  };
  reset(initial);

  return {
    reset,
    input(e) {
      // A change nobody told of (autofill, a script): nothing counts any more.
      const untold = e.before !== text;
      if (untold) flags = noneOf(e.before);
      flags = marksAfter(flags, e);
      text = e.after;
      // Nothing of the microphone can be left in an empty field.
      if (!text) spokenPart = false;
      // Undo, or a paste after a cut, may have brought it back: a spoken "yes" must not pass as typed.
      else if (
        everSpoken &&
        (untold || !(COUNTED.has(e.inputType) || e.inputType.startsWith('delete')))
      )
        spokenPart = true;
    },
    spoken(from, to) {
      const start = Math.max(0, from);
      const end = Math.min(text.length, to);
      if (!(end > start)) return;
      flags.fill(true, start, end);
      spokenPart = true;
      everSpoken = true;
    },
    snapshot: () => ({ text, typed: rangesOf(text, flags), spokenPart }),
  };
}
