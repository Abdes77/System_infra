// @vitest-environment node
// TAS1S11a: which parts of a field's text count as typed.
import { describe, expect, it } from 'vitest';
import {
  createTypedParts,
  TYPED_INSERT_MAX,
  type TypedParts,
} from '../../src/assistant/typedParts.ts';

/** A field that tells the tracker what a browser would; `[from, to)` is what is selected. */
function field(initial = '') {
  const parts = createTypedParts(initial);
  let text = initial;
  const change = (
    inputType: string,
    from: number,
    to: number,
    put: string,
    data: string | null,
    start = from,
  ) => {
    const after = text.slice(0, from) + put + text.slice(to);
    parts.input({ inputType, data, before: text, after, start });
    text = after;
  };
  const end = () => text.length;
  return {
    parts,
    text: () => text,
    change,
    type: (s: string, at = end(), to = at) => change('insertText', at, to, s, s),
    /** Character by character, as a keyboard does. */
    keys(s: string, at = end()) {
      let i = at;
      for (const c of s) {
        change('insertText', i, i, c, c);
        i += c.length;
      }
    },
    paste: (s: string, at = end(), to = at) => change('insertFromPaste', at, to, s, s),
    insert: (type: string, s: string, at = end(), to = at) => change(type, at, to, s, s),
    /** Backspace at `caret`. */
    back: (caret = end(), n = 1) =>
      change('deleteContentBackward', caret - n, caret, '', null, caret),
    del: (caret: number, n = 1) => change('deleteContentForward', caret, caret + n, '', null),
    cut: (from: number, to: number) => change('deleteByCut', from, to, '', null),
    compose: (s: string, at: number, previous: string) =>
      change('insertCompositionText', at, at + previous.length, s, s),
    /** The marked texts. */
    typed: () => marked(parts),
  };
}

const marked = (parts: TypedParts) => {
  const { text, typed } = parts.snapshot();
  return typed.map(({ from, to }) => text.slice(from, to));
};

describe('what counts', () => {
  it('typed characters, joined into one range', () => {
    const f = field();
    f.keys('Set Acme to Lost');
    expect(f.parts.snapshot()).toEqual({
      text: 'Set Acme to Lost',
      typed: [{ from: 0, to: 16 }],
      spokenPart: false,
    });
  });

  it.each([
    'insertFromPaste',
    'insertFromDrop',
    'insertReplacementText',
    'insertFromYank',
    'insertFromPasteAsQuotation',
    'insertFromComposition',
    'insertTranspose',
    'insertSomethingNew',
  ])('%s does not count', (type) => {
    const f = field();
    f.keys('a ');
    f.insert(type, 'pasted');
    expect(f.typed()).toEqual(['a ']);
  });

  it('autofill leaves nothing typed', () => {
    const f = field();
    f.keys('Set ');
    f.insert('insertFromAutofill', 'x@example.com');
    expect(f.typed()).toEqual([]);
  });

  it('a change without an input event leaves only what is typed after it', () => {
    const f = field();
    f.keys('abc');
    f.parts.input({
      inputType: 'insertText',
      data: '!',
      before: 'filled@example.com',
      after: 'filled@example.com!',
      start: 18,
    });
    expect(marked(f.parts)).toEqual(['!']);
  });

  it('a keyboard clipboard (a long insertText) does not count', () => {
    const f = field();
    f.type('x'.repeat(TYPED_INSERT_MAX + 1));
    expect(f.typed()).toEqual([]);
  });

  it('30 characters count and 31 do not', () => {
    expect(TYPED_INSERT_MAX).toBe(30);
    const thirty = field();
    thirty.type('a'.repeat(30));
    expect(thirty.typed()).toEqual(['a'.repeat(30)]);
    const more = field();
    more.type('a'.repeat(31));
    expect(more.typed()).toEqual([]);
  });

  it.each(['', 'formatBold', 'somethingElse'])('the unknown type "%s" leaves nothing', (type) => {
    const f = field();
    f.keys('abc');
    f.insert(type, 'd');
    expect(f.typed()).toEqual([]);
  });

  it('a line break is not typed text', () => {
    const f = field();
    f.keys('ab');
    f.change('insertLineBreak', 2, 2, '\n', null);
    f.keys('cd');
    expect(f.typed()).toEqual(['ab', 'cd']);
  });

  it.each([
    ['the text differs from the data', { data: 'x', after: 'abcy', start: 3 }],
    ['the start is elsewhere', { data: 'x', after: 'abcx', start: 1 }],
    ['the start is outside', { data: 'x', after: 'abcx', start: 9 }],
    ['more changed than inserted', { data: 'x', after: 'zbcx', start: 3 }],
    ['no data', { data: null, after: 'abcx', start: 3 }],
  ])('nothing counts when %s', (_, e) => {
    const f = field();
    f.keys('abc');
    f.parts.input({ inputType: 'insertText', before: 'abc', ...e });
    expect(f.parts.snapshot().typed).toEqual([]);
    expect(f.parts.snapshot().text).toBe(e.after);
  });

  it('a deletion event that adds text leaves nothing', () => {
    const f = field();
    f.keys('abc');
    f.parts.input({
      inputType: 'deleteContentBackward',
      data: null,
      before: 'abc',
      after: 'abXY',
      start: 3,
    });
    expect(marked(f.parts)).toEqual([]);
  });

  it('text the field starts with is never typed', () => {
    const f = field('to: a@example.com ');
    expect(f.typed()).toEqual([]);
    f.keys('hello');
    expect(f.typed()).toEqual(['hello']);
  });

  it('reset starts with text that is not typed', () => {
    const f = field();
    f.keys('abc');
    f.parts.reset('draft');
    expect(f.parts.snapshot()).toEqual({ text: 'draft', typed: [], spokenPart: false });
    f.parts.reset();
    expect(f.parts.snapshot().text).toBe('');
  });
});

describe('edits keep the marks', () => {
  it('a paste in the middle splits a typed part', () => {
    const f = field();
    f.keys('Set Acme to Lost');
    f.paste(' Holding', 8);
    expect(f.typed()).toEqual(['Set Acme', ' to Lost']);
  });

  it('typing inside pasted text gives a part of its own', () => {
    const f = field();
    f.paste('abcdef');
    f.keys('XY', 3);
    expect(f.typed()).toEqual(['XY']);
    expect(f.text()).toBe('abcXYdef');
  });

  it('a paste that repeats what follows it is not taken for the old text', () => {
    const f = field();
    f.keys('ab');
    f.paste('ab', 0);
    expect(f.parts.snapshot().typed).toEqual([{ from: 2, to: 4 }]);
  });

  it('a paste without data leaves nothing typed from there on', () => {
    const f = field();
    f.keys('hello world');
    f.change('insertFromPaste', 5, 5, ' big', null);
    expect(f.typed()).toEqual(['hello']);
  });

  it('a paste without data over a selection that ends alike', () => {
    const f = field();
    f.keys('hello');
    f.change('insertFromPaste', 0, 5, 'jello', null);
    expect(f.typed()).toEqual([]);
  });

  it('a paste with Windows line ends in its data', () => {
    const f = field();
    f.keys('ab');
    f.change('insertFromPaste', 1, 1, 'x\ny', 'x\r\ny');
    expect(f.typed()).toEqual(['a', 'b']);
  });

  it('backspace shortens a part', () => {
    const f = field();
    f.keys('abcd');
    f.back();
    expect(f.typed()).toEqual(['abc']);
  });

  it('a word backspace', () => {
    const f = field();
    f.keys('one two');
    f.change('deleteWordBackward', 4, 7, '', null, 7);
    expect(f.typed()).toEqual(['one ']);
  });

  it('forward delete of a paste joins the typed text', () => {
    const f = field();
    f.keys('abcd');
    f.paste('zz', 2);
    f.del(2, 2);
    expect(f.parts.snapshot().typed).toEqual([{ from: 0, to: 4 }]);
  });

  it('cut in the middle', () => {
    const f = field();
    f.keys('ab');
    f.paste('XXXX');
    f.keys('cd');
    f.cut(1, 7);
    expect(f.typed()).toEqual(['ad']);
  });

  it('backspace beside equal characters marks neither when it cannot be said', () => {
    const f = field();
    f.keys('ab');
    f.paste('b');
    f.back(2);
    expect(f.typed()).toEqual(['a']);
  });

  it('backspace in a composed word that begins with a pasted letter', () => {
    const f = field();
    f.paste('e');
    f.keys('ee');
    expect(f.parts.snapshot().typed).toEqual([{ from: 1, to: 3 }]);
    // `start` is where the composed word starts, not where the letter went.
    f.change('deleteContentBackward', 2, 3, '', null, 0);
    expect(f.parts.snapshot().typed).toEqual([{ from: 1, to: 2 }]);
  });

  it('a deleted line, with the caret inside it, before a pasted one that is alike', () => {
    const f = field();
    f.keys('a');
    f.change('insertLineBreak', 1, 1, '\n', null);
    f.paste('a\n');
    f.change('deleteEntireSoftLine', 0, 2, '', null, 1);
    expect(f.text()).toBe('a\n');
    expect(f.typed()).toEqual([]);
  });

  it('a paste whose data is empty although it put text in', () => {
    const f = field();
    f.keys('aab');
    f.change('insertFromPaste', 0, 2, 'a', '');
    expect(f.text()).toBe('ab');
    expect(f.typed()).toEqual([]);
  });

  it('undo of a deleted paste does not bring it back as typed', () => {
    const f = field();
    f.keys('ab');
    f.paste('PASTE', 1);
    f.cut(1, 6);
    f.change('historyUndo', 1, 1, 'PASTE', null);
    expect(f.text()).toBe('aPASTEb');
    expect(f.typed()).toEqual([]);
  });

  it('redo that brings text back does not count', () => {
    const f = field();
    f.keys('ab');
    f.change('historyRedo', 2, 2, 'cd', null);
    expect(f.typed()).toEqual([]);
  });

  it('undo to a pasted word that the typed text began with', () => {
    const f = field();
    f.paste('Lost');
    f.type('Lost and more', 0, 4);
    f.change('historyUndo', 0, 13, 'Lost', null);
    expect(f.typed()).toEqual([]);
    f.keys(' now');
    expect(f.typed()).toEqual([' now']);
  });

  it('select all and type', () => {
    const f = field('a long draft');
    f.type('y', 0, f.text().length);
    f.keys('es');
    expect(f.typed()).toEqual(['yes']);
  });

  it('typing over a part of a paste', () => {
    const f = field();
    f.paste('abcdef');
    f.type('Z', 2, 4);
    expect(f.typed()).toEqual(['Z']);
  });
});

describe('scripts and compositions', () => {
  it('emoji, counted in UTF-16 units', () => {
    const f = field();
    f.keys('hi 👩‍👩‍👧 ok');
    expect(f.typed()).toEqual(['hi 👩‍👩‍👧 ok']);
    const long = field();
    long.type('😀'.repeat(16));
    expect(long.typed()).toEqual([]);
  });

  it('half a surrogate pair is in no part', () => {
    const f = field();
    f.paste('😀');
    f.parts.spoken(1, 2);
    expect(f.parts.snapshot().typed).toEqual([]);
  });

  it('a combining mark typed after a pasted letter is a part of its own', () => {
    const f = field();
    f.paste('e');
    f.type('\u0301');
    expect(f.parts.snapshot().typed).toEqual([{ from: 1, to: 2 }]);
  });

  it('Arabic and Hebrew text', () => {
    const f = field();
    f.keys('غيّر الحالة');
    f.paste(' Acme');
    f.keys(' إلى');
    expect(f.typed()).toEqual(['غيّر الحالة', ' إلى']);
    const hebrew = field();
    hebrew.keys('שלום');
    expect(hebrew.typed()).toEqual(['שלום']);
  });

  it('a Japanese composition that replaces its own text counts once', () => {
    const f = field();
    let previous = '';
    for (const step of ['n', 'に', 'にh', 'にほ', 'にほn', 'にほん', '日本']) {
      f.compose(step, 0, previous);
      previous = step;
    }
    expect(f.parts.snapshot()).toEqual({
      text: '日本',
      typed: [{ from: 0, to: 2 }],
      spokenPart: false,
    });
  });

  it('a composition that grows past 30 characters is not typed', () => {
    const f = field();
    f.compose('あ'.repeat(30), 0, '');
    expect(f.typed()).toEqual(['あ'.repeat(30)]);
    f.compose('あ'.repeat(31), 0, 'あ'.repeat(30));
    expect(f.typed()).toEqual([]);
  });

  it('Swedish dead keys', () => {
    const f = field();
    f.keys('Malm');
    f.compose('¨', 4, '');
    f.compose('ö', 4, '¨');
    expect(f.typed()).toEqual(['Malmö']);
  });

  it('a composition over a pasted word keeps what it leaves as it was', () => {
    const f = field();
    f.paste('Lost');
    f.compose('Losts', 0, 'Lost');
    expect(f.typed()).toEqual(['s']);
  });

  it('500 compositions in a row give one range', () => {
    const f = field();
    for (let i = 0; i < 500; i += 1) {
      const at = f.text().length;
      f.compose('k', at, '');
      f.compose('か', at, 'k');
    }
    expect(f.parts.snapshot().typed).toEqual([{ from: 0, to: 500 }]);
  });

  it('200 parts are sent and 201 are none', () => {
    const f = field();
    for (let i = 0; i < 200; i += 1) {
      f.type('a');
      f.paste('.');
    }
    expect(f.parts.snapshot().typed).toHaveLength(200);
    f.type('a');
    expect(f.parts.snapshot().typed).toEqual([]);
  });
});

describe('spoken text', () => {
  it('is marked as typed and said to be spoken, until the field is empty', () => {
    const f = field();
    f.keys('a ');
    f.insert('insertFromSpeech', 'b'.repeat(40));
    expect(f.typed()).toEqual(['a ']);
    f.parts.spoken(2, 42);
    expect(f.parts.snapshot()).toMatchObject({
      typed: [{ from: 0, to: 42 }],
      spokenPart: true,
    });
    f.back(f.text().length, 40);
    expect(f.parts.snapshot().spokenPart).toBe(true);
    f.cut(0, 2);
    expect(f.parts.snapshot().spokenPart).toBe(false);
  });

  it.each([
    ['undo', 'historyUndo', null],
    ['a paste of what was cut', 'insertFromPaste', 'yes'],
  ])('stays spoken when %s brings it back into the empty field', (_, type, data) => {
    const f = field();
    f.insert('insertFromSpeech', 'yes');
    f.parts.spoken(0, 3);
    f.cut(0, 3);
    expect(f.parts.snapshot().spokenPart).toBe(false);
    f.change(type, 0, 0, 'yes', data);
    expect(f.parts.snapshot()).toEqual({ text: 'yes', typed: [], spokenPart: true });
  });

  it('is forgotten by an empty field that is typed in again, and by reset', () => {
    const f = field();
    f.insert('insertFromSpeech', 'yes');
    f.parts.spoken(0, 3);
    f.cut(0, 3);
    f.keys('yess');
    f.back();
    expect(f.parts.snapshot()).toMatchObject({ typed: [{ from: 0, to: 3 }], spokenPart: false });
    f.parts.reset();
    f.parts.input({
      inputType: 'insertFromPaste',
      data: 'x',
      before: '',
      after: 'x',
      start: 0,
    });
    expect(f.parts.snapshot().spokenPart).toBe(false);
  });

  it('ignores a range outside the text', () => {
    const f = field('ab');
    f.parts.spoken(5, 9);
    f.parts.spoken(1, 1);
    expect(f.parts.snapshot()).toMatchObject({ typed: [], spokenPart: false });
  });
});

describe('random edits', () => {
  it('1,000 sequences: nothing that was not typed is ever inside a part', () => {
    let seed = 20261225;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    // Few characters, so that places are often mistakable.
    const word = (max: number) =>
      Array.from({ length: 1 + random(max) }, () => 'aab '[random(4)]).join('');
    let marks = 0;

    for (let run = 0; run < 1000; run += 1) {
      const initial = random(3) === 0 ? word(6) : '';
      const f = field(initial);
      /** For every unit of the text, whether a person typed it. */
      let truth = new Array<boolean>(initial.length).fill(false);
      const did: string[] = [];
      for (let step = 0; step < 30; step += 1) {
        const length = f.text().length;
        const a = random(length + 1);
        const b = random(3) === 0 ? a + random(length - a + 1) : a;
        const put = word(random(8) === 0 ? 40 : 4);
        const apply = (from: number, to: number, n: number, typed: boolean) => {
          truth = [...truth.slice(0, from), ...Array(n).fill(typed), ...truth.slice(to)];
        };
        const kind = random(9);
        did.push(`${kind}:${a}-${b}:${put}`);
        if (kind <= 1) {
          f.type(put, a, b);
          apply(a, b, put.length, put.length <= 30);
        } else if (kind === 2) {
          const data = random(3) === 0 ? null : put;
          f.change('insertFromPaste', a, b, put, data);
          apply(a, b, put.length, false);
        } else if (kind === 3 && a > 0) {
          const n = 1 + random(Math.min(a, 3));
          f.back(a, n);
          apply(a - n, a, 0, false);
        } else if (kind === 4 && a < length) {
          f.del(a);
          apply(a, a + 1, 0, false);
        } else if (kind === 5 && b > a) {
          if (random(2)) f.cut(a, b);
          else f.change('deleteContentBackward', a, b, '', null);
          apply(a, b, 0, false);
        } else if (kind === 6) {
          // Undo or redo: text comes back, goes, or both.
          const back = random(2) ? put : '';
          f.change(random(2) ? 'historyUndo' : 'historyRedo', a, b, back, null);
          apply(a, b, back.length, false);
        } else if (kind === 7) {
          // A composition of two steps; what was composed by the user is the user's.
          const first = word(3);
          f.change('insertCompositionText', a, b, first, first);
          apply(a, b, first.length, true);
          f.compose(put, a, first);
          apply(a, a + first.length, put.length, put.length <= 30);
        } else if (kind === 8) {
          f.insert(random(2) ? 'insertReplacementText' : 'insertFromDrop', put, a, b);
          apply(a, b, put.length, false);
        }
        const { text, typed } = f.parts.snapshot();
        expect(text).toBe(f.text());
        let end = -1;
        for (const range of typed) {
          expect(range.from).toBeGreaterThan(end);
          expect(range.to).toBeGreaterThan(range.from);
          end = range.to;
          for (let i = range.from; i < range.to; i += 1) {
            if (!truth[i]) expect.fail(`run ${run}, unit ${i} of "${text}": ${did.join(' | ')}`);
            marks += 1;
          }
        }
        expect(end).toBeLessThanOrEqual(text.length);
      }
    }
    // The test would hold for a tracker that marks nothing.
    expect(marks).toBeGreaterThan(3_000);
  });
});
