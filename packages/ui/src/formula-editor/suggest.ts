// What can be written at the cursor. Pure text work: the editor imports no parser, so this reads
// only what it needs (words, text literals, brackets). The check of the caller decides what is right.
import type { FormulaFunction, FormulaName } from './types.ts';

export interface WordAt {
  /** The piece a suggestion replaces. */
  from: number;
  to: number;
  /** What stands before the cursor in that piece; in a literal, its content without the quote. */
  word: string;
  /** The names before the dots: `customer.region.na` has `['customer', 'region']`. */
  path: string[];
  /** The cursor is inside a text literal; `from` is then its opening quote. */
  literal: boolean;
}

export interface Suggestion {
  kind: FormulaName['kind'] | 'function' | 'option';
  label: string;
  /** The name or the option id. */
  name: string;
  from: number;
  to: number;
  insert: string;
  /** Where the cursor goes, counted from `from`. */
  cursor: number;
  /** The list opens again after this one (a relation). */
  again: boolean;
}

const WORD = /[\p{L}\p{M}\p{N}_]/u;
const DOTTED_END = /[\p{L}\p{M}\p{N}_.]*$/u;
const DOTTED_START = /^\s*([\p{L}\p{M}\p{N}_.]+)/u;
const SIGN = /[(),=<>&+*/]/;

interface Literal {
  from: number;
  /** The closing quote, or -1 when the literal is not closed. */
  close: number;
}

/** The text literals; `""` inside one is a quote, as the language has it. */
function literals(text: string): Literal[] {
  const found: Literal[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '"') continue;
    let j = i + 1;
    while (j < text.length && (text[j] !== '"' || text[j + 1] === '"'))
      j += text[j] === '"' ? 2 : 1;
    found.push({ from: i, close: j < text.length ? j : -1 });
    i = j;
  }
  return found;
}

/** The text with every literal's inside blanked, so that brackets and words in it do not count. */
function withoutLiterals(text: string): string {
  let out = text;
  for (const { from, close } of literals(text)) {
    const end = close === -1 ? text.length : close;
    out = out.slice(0, from + 1) + '_'.repeat(end - from - 1) + out.slice(end);
  }
  return out;
}

export function wordAt(text: string, caret: number): WordAt {
  const all = literals(text);
  const literal = all.find((l) => caret > l.from && (l.close === -1 || caret <= l.close));
  if (literal) {
    // A quote just typed before other literals takes the next one's opening quote for its end; the
    // last literal is then open. What follows the cursor is formula and stays.
    const stray = all.at(-1)?.close === -1 && SIGN.test(text.slice(caret, literal.close));
    return {
      from: literal.from,
      to: literal.close === -1 || stray ? caret : literal.close + 1,
      word: text.slice(literal.from + 1, caret),
      path: [],
      literal: true,
    };
  }
  const dotted = DOTTED_END.exec(text.slice(0, caret))?.[0] ?? '';
  const path = dotted.split('.');
  const word = path.pop() ?? '';
  let to = caret;
  while (to < text.length && WORD.test(text[to] as string)) to++;
  return { from: caret - word.length, to, word, path, literal: false };
}

interface Frame {
  /** The function name, or null for a plain bracket. */
  name: string | null;
  open: number;
  index: number;
  where: boolean;
}

/** The brackets still open at the cursor, innermost last. */
function framesAt(text: string, caret: number): Frame[] {
  const code = withoutLiterals(text).slice(0, caret);
  const frames: Frame[] = [];
  for (const m of code.matchAll(/[(),]|\bWHERE\b/g)) {
    const top = frames[frames.length - 1];
    if (m[0] === '(') {
      const name = /(?<![\p{L}\p{M}\p{N}_.])[A-Z][A-Z0-9_]*$/u.exec(code.slice(0, m.index));
      frames.push({ name: name?.[0] ?? null, open: m.index, index: 0, where: false });
    } else if (m[0] === ')') frames.pop();
    else if (top && m[0] === ',') top.index++;
    else if (top) top.where = true;
  }
  return frames;
}

/** The call the cursor is in and which of its arguments, counted from 0. */
export function callAt(text: string, caret: number): { name: string; index: number } | null {
  const frame = framesAt(text, caret).findLast((f) => f.name !== null);
  return frame?.name ? { name: frame.name, index: frame.index } : null;
}

/** The first argument of the call that opens at `open`, when it is a name. */
const firstArgument = (text: string, open: number): string | null =>
  DOTTED_START.exec(text.slice(open + 1))?.[1] ?? null;

/**
 * The name a literal that opens at `literalFrom` is compared with: what stands before `=` or `<>`,
 * or the first argument of `IN`, or of `SWITCH` for a case.
 */
export function choiceAt(text: string, literalFrom: number): string | null {
  const before = text.slice(0, literalFrom).trimEnd();
  const compared = /([\p{L}\p{M}\p{N}_.]+)\s*(?:<>|(?<![<>])=)$/u.exec(before);
  if (compared) return compared[1] as string;
  if (!/[(,]$/.test(before)) return null;
  const frame = framesAt(text, literalFrom).at(-1);
  if (!frame || frame.index === 0) return null;
  if (frame.name !== 'IN' && !(frame.name === 'SWITCH' && frame.index % 2 === 1)) return null;
  return firstArgument(text, frame.open);
}

/** The names that stand at the cursor: after `WHERE`, those of the relation the call reads. */
function namesAt(text: string, caret: number, names: readonly FormulaName[]) {
  const frame = framesAt(text, caret).findLast((f) => f.where);
  if (!frame) return names;
  const relation = firstArgument(text, frame.open)?.split('.')[0];
  return names.find((n) => n.name === relation)?.children?.() ?? [];
}

/**
 * The names after `path`, and whether a relation among them may be followed further. Two
 * references are walked at most; a reverse relation takes one field. So does a variable, counted
 * from the last one on the path: a variable may hold variables (`trigger.record.amount`).
 */
function walk(path: readonly string[], names: readonly FormulaName[]) {
  let list = names;
  let depth = 2;
  for (const [i, segment] of path.entries()) {
    const step = list.find((n) => n.name === segment);
    if (step?.kind === 'variable') depth = i + 1;
    else if (i === 0 && step?.kind === 'reverse') depth = 1;
    // A reverse relation is a name only by itself, never behind a dot.
    list = i < depth ? (step?.children?.() ?? []).filter((n) => n.kind !== 'reverse') : [];
  }
  return { list, deeper: path.length < depth };
}

export function suggestionsAt(
  text: string,
  caret: number,
  names: readonly FormulaName[],
  functions: readonly FormulaFunction[],
  lang: string,
): Suggestion[] {
  const at = wordAt(text, caret);
  // Names and ids are written the same in every language (in Turkish `IF` is no capital of `if`);
  // a label is compared as its reader writes it.
  const name = at.word.toLowerCase();
  const label = at.word.toLocaleLowerCase(lang);
  const starts = (s: string) => s.toLowerCase().startsWith(name);
  const has = (s: { name: string; label: string }) =>
    s.name.toLowerCase().includes(name) || s.label.toLocaleLowerCase(lang).includes(label);
  const scope = namesAt(text, at.literal ? at.from : caret, names);
  const { from, to } = at;

  if (at.literal) {
    const compared = choiceAt(text, from)?.split('.');
    const last = compared?.pop();
    const field = compared && walk(compared, scope).list.find((n) => n.name === last);
    const options = (field?.options ?? []).map((o): Suggestion => {
      const insert = `"${o.id.replaceAll('"', '""')}"`;
      const cursor = insert.length;
      return { kind: 'option', label: o.label, name: o.id, from, to, insert, cursor, again: false };
    });
    const begins = (o: Suggestion) =>
      starts(o.name) || o.label.toLocaleLowerCase(lang).startsWith(label);
    return [...options.filter(begins), ...options.filter((o) => !begins(o) && has(o))];
  }

  if (/^\p{N}/u.test(at.word)) return [];
  const { list, deeper } = walk(at.path, scope);
  const named = list.map((n): Suggestion => {
    // A variable with fields is never used alone, so it is written with its dot.
    const again =
      (deeper && n.kind === 'relation') || (n.kind === 'variable' && n.children !== undefined);
    const insert = again ? `${n.name}.` : n.name;
    const cursor = insert.length;
    return { kind: n.kind, label: n.label, name: n.name, from, to, insert, cursor, again };
  });
  const called = (at.path.length === 0 ? functions : []).map((f): Suggestion => {
    const bracket = text[to] === '(';
    const insert = bracket ? f.name : `${f.name}(`;
    const cursor = f.name.length + 1;
    return {
      kind: 'function',
      label: f.name,
      name: f.name,
      from,
      to,
      insert,
      cursor,
      again: false,
    };
  });
  const first = [...named, ...called].filter((s) => starts(s.name));
  const rest = [...named, ...called].filter((s) => !starts(s.name) && has(s));
  return [...first, ...rest];
}
