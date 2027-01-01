// `findActions`: the actions a signed-in user may use, found by the words of a question
// (docs/design/part-46.md 4.1). No model, no table and no database: the rows, their English titles
// and the contract are indexed once per process. What the user may not use is absent, and nothing
// says that it exists.
import type { JsonValue, ProcedureMeta } from '@erp/api-contract';
import type { TenantContext } from '../middleware/context.ts';
import { passesGate } from '../middleware/gate.ts';
import { allRules } from './rules/index.ts';
import { cutText, offeredAction, outsideAssistant } from './run.ts';
import { assistantText } from './text.ts';

export interface FoundAction {
  path: string;
  title: string;
  about: string;
  class: 'read' | 'write' | 'always';
  /** The JSON Schema of the input as text; one over 4,000 characters is cut and says so. */
  input: string;
}

const LIMIT_MAX = 10;
const INPUT_MAX = 4_000;
/** Without it the rest of a cut schema would count as not there, a required member too. */
const INPUT_MARK = '… [cut: the input takes more than this]';
/** The schema of an input as text; a procedure without one takes anything, as the empty one does. */
export const inputText = (schema: JsonValue): string =>
  cutText(JSON.stringify(schema ?? {}), INPUT_MAX, INPUT_MARK);
/** What is read of a query, so that a long one takes no longer. */
const QUERY_CHARS_MAX = 1_000;
const QUERY_WORDS_MAX = 32;
/** The shortest word that also finds the longer words it begins (`book`: `booking`). */
const PREFIX_MIN = 4;

/** Words that say nothing about an action; the `about` of every row is full of them. */
const EMPTY_WORDS = new Set(
  'a an the this that these those it its i me my we our you your he she they and or of to in on at by for from with as is are was be been do does can could will would please want need use when if so'.split(
    ' ',
  ),
);

/** A plural without its ending: enough for the English of the rows. */
function singular(word: string): string {
  if (word.length < 4 || /(?:ss|us|is)$/.test(word)) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(?:ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith('s') ? word.slice(0, -1) : word;
}

/** The words of a text or a path (`workflows.runGet`: workflow, run, get), each once. */
function wordsOf(text: string): Set<string> {
  const parts = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  return new Set((parts ?? []).filter((word) => !EMPTY_WORDS.has(word)).map(singular));
}

interface IndexedAction {
  found: FoundAction;
  meta: ProcedureMeta;
  /** The words of each part of the row and what a match in it is worth. */
  parts: { words: Set<string>; weight: number }[];
}

let index: readonly IndexedAction[] | undefined;
function indexedActions(): readonly IndexedAction[] {
  index ??= [...allRules().keys()].flatMap((path) => {
    const action = offeredAction(path);
    if (action === null) return [];
    const { rule, meta } = action;
    const title = assistantText(`assistant.actions.${path}`);
    const input = inputText(action.input);
    return [
      {
        found: { path, title, about: rule.about, class: rule.class, input },
        meta,
        parts: [
          { words: wordsOf(`${path} ${title}`), weight: 5 },
          { words: wordsOf((rule.words ?? []).join(' ')), weight: 3 },
          { words: wordsOf(rule.about), weight: 1 },
        ],
      },
    ];
  });
  return index;
}

const begins = (long: string, short: string): boolean =>
  short.length >= PREFIX_MIN && long.startsWith(short);

/** 1 for a word that is there, a half for one that begins a word there or the other way round. */
function matchOf(asked: string, words: ReadonlySet<string>): number {
  if (words.has(asked)) return 1;
  for (const word of words) if (begins(word, asked) || begins(asked, word)) return 0.5;
  return 0;
}

function scoreOf(asked: readonly string[], { parts }: IndexedAction): number {
  let score = 0;
  for (const word of asked) {
    // The best place of a word counts, not how often a row repeats it.
    score += Math.max(...parts.map(({ words, weight }) => weight * matchOf(word, words)));
  }
  return score;
}

/** 1 to 10; 10 without a number: a model may have written the limit. */
const limitOf = (limit: unknown): number =>
  typeof limit !== 'number' || Number.isNaN(limit)
    ? LIMIT_MAX
    : Math.min(LIMIT_MAX, Math.max(1, Math.trunc(limit)));

/**
 * Where a row stands among those that match equally well: by its path, but for the rows of
 * `personal.`, which stand right behind those of `records.`. "Delete a deal" or "change a deal" says
 * the verb alone, which both share, and is not to find one's own page before the record. They stand
 * behind no row more: one that is no longer among the first ten cannot be found at all.
 */
const placeOf = (path: string): string =>
  path.startsWith('personal.') ? `records.~${path}` : path;

/** Of two paths that match equally well, which comes first (`placeOf`). */
const byPath = (a: string, b: string): number => (placeOf(a) < placeOf(b) ? -1 : 1);

/**
 * The actions `query` finds, best first and equal ones by `byPath`, among those the user passes at the
 * gate now (stage, feature, grant). The quota is not asked: it answers when the action runs.
 */
export function findActions(
  ctx: TenantContext,
  q: { query: string; limit?: number },
): FoundAction[] {
  if (outsideAssistant(ctx)) return [];
  const query = typeof q.query === 'string' ? q.query : '';
  const asked = [...wordsOf(query.slice(0, QUERY_CHARS_MAX))].slice(0, QUERY_WORDS_MAX);
  return indexedActions()
    .map((action) => ({ action, score: scoreOf(asked, action) }))
    .filter(({ action, score }) => score > 0 && passesGate(ctx, action.meta))
    .sort((a, b) => b.score - a.score || byPath(a.action.found.path, b.action.found.path))
    .slice(0, limitOf(q.limit))
    .map(({ action }) => ({ ...action.found }));
}
