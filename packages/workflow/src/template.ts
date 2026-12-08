// Templates and author texts (docs/design/part-08.md 2.20, 4.2a). A template is text with
// `{{ formula }}` placeholders; `parseTemplate` splits it into text and placeholders with their
// positions and never parses a formula (that is the injected checker's work). Author text names
// only `{record}`, `{actor}` and `{count}`, never a formula.
import { WORKFLOW_LIMITS } from './limits.ts';
import type { WorkflowIssue } from './types.ts';

/** A placeholder: its trimmed formula and the UTF-16 indices of its first and one past its last character. */
export type TemplatePlaceholder = { formula: string; from: number; to: number };

export type ParsedTemplate =
  | { ok: true; parts: (string | TemplatePlaceholder)[] }
  | { ok: false; issues: WorkflowIssue[] };

/** The placeholder formula that stands for the literal text `{{`. */
const LITERAL_OPEN = '"{{"';

/** Characters counted in code points, as the shape counts a formula. */
const chars = (s: string): number => [...s].length;

/**
 * The index of the `}}` closing a placeholder whose inner text starts at `start`, skipping text
 * literals (`"…"`, where `""` is a quote); `-1` when nothing closes it.
 */
function closingAt(text: string, start: number): number {
  let i = start;
  while (i < text.length) {
    if (text[i] === '"') {
      i += 1;
      for (;;) {
        if (i >= text.length) return -1;
        if (text[i] === '"') {
          if (text[i + 1] === '"') i += 2;
          else break;
        } else i += 1;
      }
      i += 1;
    } else if (text.startsWith('}}', i)) {
      return i;
    } else i += 1;
  }
  return -1;
}

/**
 * Splits a template into text and placeholders. `{{` opens a placeholder; inside, a text literal
 * runs to the next `"` not followed by another `"`, and the first `}}` outside a literal closes it.
 * The formula is the inner text trimmed; `{{"{{"}}` is the literal text `{{`; a `}}` outside a
 * placeholder is text. Text parts are non-empty and never next to each other. Refused, with code
 * `invalid_template` at path `''` and every issue of the text: a `{{` never closed, an empty
 * placeholder, a formula over 4,000 characters, more than 20 placeholders (one issue, at the 21st).
 */
export function parseTemplate(text: string): ParsedTemplate {
  const parts: (string | TemplatePlaceholder)[] = [];
  const issues: WorkflowIssue[] = [];
  const bad = (from: number, to: number) =>
    issues.push({ path: '', code: 'invalid_template', from, to });
  const pushText = (s: string) => {
    if (s === '') return;
    const last = parts.length - 1;
    if (typeof parts[last] === 'string') parts[last] = `${parts[last]}${s}`;
    else parts.push(s);
  };
  let count = 0;
  let textStart = 0;
  let i = 0;
  while (i < text.length) {
    if (!text.startsWith('{{', i)) {
      i += 1;
      continue;
    }
    pushText(text.slice(textStart, i));
    const close = closingAt(text, i + 2);
    if (close < 0) {
      bad(i, text.length);
      textStart = text.length;
      break;
    }
    const inner = text.slice(i + 2, close);
    const formula = inner.trim();
    const from = i + 2 + (inner.length - inner.trimStart().length);
    const to = from + formula.length;
    if (formula === '') {
      bad(i, close + 2);
    } else if (formula === LITERAL_OPEN) {
      pushText('{{');
    } else {
      count += 1;
      if (chars(formula) > WORKFLOW_LIMITS.formulaChars) bad(from, to);
      if (count === WORKFLOW_LIMITS.templatePlaceholders + 1) bad(from, to);
      parts.push({ formula, from, to });
    }
    i = close + 2;
    textStart = i;
  }
  pushText(text.slice(textStart));
  return issues.length > 0 ? { ok: false, issues } : { ok: true, parts };
}

/** The placeholders author text may name. */
const AUTHOR_WORDS: ReadonlySet<string> = new Set(['record', 'actor', 'count']);

/**
 * The issues of an author text at `path`: `author_text_formula` at each `{{` (left to right, not
 * overlapping), `invalid_template` at each `{word}` other than `{record}`, `{actor}`, `{count}`
 * that is not part of a `{{` or a `}}`.
 */
export function authorTextIssues(text: string, path: string): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];
  for (const m of text.matchAll(/\{\{/g)) {
    issues.push({ path, code: 'author_text_formula', from: m.index, to: m.index + 2 });
  }
  for (const m of text.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
    const from = m.index;
    const to = from + m[0].length;
    if (AUTHOR_WORDS.has(m[1] as string) || text[from - 1] === '{' || text[to] === '}') continue;
    issues.push({ path, code: 'invalid_template', from, to });
  }
  return issues;
}

/** The issues of a template at `path`: those of `parseTemplate`, at that path. */
export function templateIssues(text: string, path: string): WorkflowIssue[] {
  const parsed = parseTemplate(text);
  return parsed.ok ? [] : parsed.issues.map((issue) => ({ ...issue, path }));
}
