// `findActions`: the actions a signed-in user may use, found by the words of a question
// (docs/design/part-46.md 4.1). No model, no table and no database: the rows, their English titles
// and the contract are indexed once per process, and the record types come with the context. What the user may not use is absent, and nothing
// says that it exists.
import type { ProcedureMeta } from '@erp/api-contract';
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
    // A procedure without an input schema takes anything, as the empty schema does.
    const input = cutText(JSON.stringify(action.input ?? {}), INPUT_MAX, INPUT_MARK);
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

/** What a user calls a record by: the one-word keys of the record types they may read. */
function recordNames({ schema, policy }: Pick<TenantContext, 'schema' | 'policy'>): Set<string> {
  const names = schema.types
    .filter(({ id }) => (policy.types[id] ?? policy.all)?.read.allow === true)
    // `x_` begins the key of a type of the workspace's own.
    .map(({ key }) => [...wordsOf(key.replace(/^x_/, ''))])
    .filter((words) => words.length === 1);
  return new Set(names.flat());
}

function scoreOf(
  asked: readonly string[],
  names: ReadonlySet<string>,
  { parts }: IndexedAction,
): number {
  // The best place of a word counts, not how often a row repeats it.
  const best = (word: string): number =>
    Math.max(...parts.map(({ words, weight }) => weight * matchOf(word, words)));
  let score = 0;
  // The rows know no record type: a word that names one says `record` to them.
  for (const word of asked) {
    score += names.has(word) ? Math.max(best(word), best('record')) : best(word);
  }
  return score;
}

/** 1 to 10; 10 without a number: a model may have written the limit. */
const limitOf = (limit: unknown): number =>
  typeof limit !== 'number' || Number.isNaN(limit)
    ? LIMIT_MAX
    : Math.min(LIMIT_MAX, Math.max(1, Math.trunc(limit)));

/**
 * The actions `query` finds, best first and equal ones by path, among those the user passes at the
 * gate now (stage, feature, grant). The quota is not asked: it answers when the action runs.
 */
export function findActions(
  ctx: TenantContext,
  q: { query: string; limit?: number },
): FoundAction[] {
  if (outsideAssistant(ctx)) return [];
  const query = typeof q.query === 'string' ? q.query : '';
  const asked = [...wordsOf(query.slice(0, QUERY_CHARS_MAX))].slice(0, QUERY_WORDS_MAX);
  const names = recordNames(ctx);
  return indexedActions()
    .map((action) => ({ action, score: scoreOf(asked, names, action) }))
    .filter(({ action, score }) => score > 0 && passesGate(ctx, action.meta))
    .sort((a, b) => b.score - a.score || (a.action.found.path < b.action.found.path ? -1 : 1))
    .slice(0, limitOf(q.limit))
    .map(({ action }) => ({ ...action.found }));
}
