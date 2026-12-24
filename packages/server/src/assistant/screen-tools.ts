// The two tools a language model makes a screen with: `get_blocks` tells what blocks there are,
// `show_screen` takes a screen, checks and tries it (`checkScreen`, `probeScreen`) and hands the
// issues back, so that the model can repair it once. Nothing is registered and no model is called
// here: whoever runs the model gives each tool to the AI SDK's `tool()` and passes `execute` the
// access of the person who asks and the run (`newScreenRun`) of the answer being made.
//
// The texts are for the model, not for people, so they are in English and in no catalog.
import {
  SCREEN_BLOCKS,
  SCREEN_LIMITS,
  type ScreenBlockType,
  type ScreenDoc,
  screenDraftSchema,
} from '@erp/api-contract/screen';
import { z } from 'zod';
import type { ScreenRef } from './screen-refs.ts';
import { askColumns } from './screen-versions.ts';
import {
  checkScreen,
  plainJson,
  probeScreen,
  type ScreenBlock,
  type ScreenBlocks,
  type ScreenContext,
  type ScreenIssue,
  screenBlocks,
} from './screens.ts';

/** What one answer of the model has done so far. */
export interface ScreenRun {
  /** The screens given to `show_screen`, clean or not. */
  tries: number;
  /** The last clean screen: the one the person sees. */
  screen: ScreenDoc | null;
}
export const newScreenRun = (): ScreenRun => ({ tries: 0, screen: null });

interface ScreenTool<Input> {
  description: string;
  inputSchema: z.ZodType<Input>;
  execute(input: Input, at: { ctx: ScreenContext; run: ScreenRun }): Promise<unknown>;
}

/** The screens one answer of the model may try. */
const TRIES_MAX = 2;
/** The most characters of JSON `get_blocks` answers. */
const BLOCKS_MAX_CHARS = 12_000;

type Members = Record<string, unknown>;
const isObject = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

// ---------- get_blocks ----------

const USE: Record<ScreenBlockType, string> = {
  figure: 'One number: how many records, or the sum or average of a number or money field.',
  chart: 'Records counted or added up for each value of a field, or for each period of a date.',
  list: 'Records as rows with the columns you choose, sorted, with totals if you want them.',
  board: 'Records as cards, in one column for each option of a single choice field.',
  calendar: 'Records on the day of a date or date-time field, from up to three record types.',
  detail: 'The fields of one record whose id you know.',
  text: 'A heading or a short explanation in Markdown; also holds other blocks together.',
  tabs: 'Blocks behind tabs, when there is too much for one view.',
};

const GENERAL = {
  screen:
    'A screen is a title and one root block. To show several blocks, make the root a text block and the others its children. Leave out id and v of a block. A text is an object of language code to text, like { "en": "Open deals" }.',
  limits: {
    blocks: SCREEN_LIMITS.blocks,
    depth: SCREEN_LIMITS.depth,
    bytes: SCREEN_LIMITS.bytes,
    titleCharacters: SCREEN_LIMITS.title,
  },
  filter: [
    'A filter is { "v": 1, "root": node }. A node is { "op": "and" or "or", "args": [nodes] }, { "op": "not", "arg": node }, { "op": "empty", "arg": operand } or a comparison { "op", "left": operand, "right": operand }.',
    'The op of a comparison is eq, ne, lt, lte, gt, gte, contains or startsWith; or in, hasAny or hasAll, whose right is a list of operands.',
    'An operand is { "field": field id }, { "value": text, number, true, false or { "amount": minor units, "currency": "EUR" } } or { "var": "user.id", "now" or "today" }, and no other var. An option of a choice is its id, a date "2026-01-31", a time "2026-01-31T09:00:00.000Z".',
  ],
};

/** What a block of the answer says of the blocks below it. */
function holdsOf({ entry }: ScreenBlock): string | undefined {
  if (entry.type === 'tabs') return 'slots: { "<id of a tab>": [blocks] }';
  return entry.slots === 'children' ? 'children: [blocks]' : undefined;
}

/** What the server makes or refuses, so that the model need not know of it. */
const isUntold = (ref: ScreenRef | undefined): boolean =>
  ref?.is === 'refused' || (ref?.is === 'made' && ref.as === 'variable');

const letters = (text: unknown) =>
  String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/**
 * A JSON Schema of the catalogue as the model needs it: without `$schema`, `x-*`, a title that
 * repeats the name of its setting, and the settings of `isUntold`. `path` is written as in
 * `SCREEN_REFS`. Null for an object of which nothing is left.
 */
function toldSchema(
  schema: Members,
  refs: ScreenBlock['refs'],
  path = '',
  name?: string,
): Members | null {
  const out: Members = {};
  let gone: string[] = [];
  for (const [key, value] of Object.entries(schema)) {
    if (key === '$schema' || key.startsWith('x-')) continue;
    if (key === 'title' && name !== undefined && letters(value) === letters(name)) continue;
    if (key === 'properties' && isObject(value)) {
      const told = Object.entries(value).flatMap(([member, below]) => {
        const at = path === '' ? member : `${path}.${member}`;
        const kept = isUntold(refs[at]) ? null : toldSchema(below as Members, refs, at, member);
        return kept ? [[member, kept] as const] : [];
      });
      out.properties = Object.fromEntries(told);
      gone = Object.keys(value).filter((member) => !told.some(([left]) => left === member));
      if (gone.length > 0 && told.length === 0) return null;
    } else if (key === 'items' && isObject(value)) {
      out.items = toldSchema(value, refs, `${path}[]`) ?? {};
    } else if (key === 'anyOf' && Array.isArray(value)) {
      out.anyOf = value.flatMap((branch) => toldSchema(branch, refs, path) ?? []);
    } else out[key] = value;
  }
  if (gone.length > 0 && Array.isArray(out.required)) {
    out.required = out.required.filter((member) => !gone.includes(member));
  }
  return out;
}

/**
 * What `get_blocks` answers over the blocks given: those asked for by `types`, or all without
 * `types` or with an empty list. A type that is not among them is left out without a word. At most
 * `BLOCKS_MAX_CHARS` characters: what no longer fits is given by name, from the last block on.
 */
export function blocksAnswer(blocks: ScreenBlocks, types: readonly string[] = []) {
  const offered = SCREEN_BLOCKS.flatMap((type) => {
    const block = blocks.get(type);
    if (!block || (types.length > 0 && !types.includes(type))) return [];
    const holds = holdsOf(block);
    const settings = askColumns(type, toldSchema(block.entry.settings, block.refs));
    return [{ type, use: USE[type], settings, ...(holds !== undefined && { holds }) }];
  });
  const withWhole = (count: number) => {
    const named = offered.slice(count).map(({ type }) => type);
    return {
      ...GENERAL,
      blocks: offered.slice(0, count),
      ...(named.length > 0 && {
        more: { types: named, note: 'Call get_blocks again with these names in "types".' },
      }),
    };
  };
  let count = offered.length;
  while (count > 0 && JSON.stringify(withWhole(count)).length > BLOCKS_MAX_CHARS) count--;
  return withWhole(count);
}

const getBlocks: ScreenTool<{ types?: string[] | undefined }> = {
  description:
    'The blocks a screen may hold: when to use each, the JSON schema of its settings and whether it holds other blocks; also the limits of a screen and how a filter is written. Call it before show_screen. With types: only those blocks.',
  inputSchema: z.object({ types: z.array(z.string()).max(8).optional() }),
  execute: async ({ types }, { ctx }) => blocksAnswer(screenBlocks(ctx.features), types),
};

// ---------- show_screen ----------

/** The shape as the model is told it. Nothing is refused by it: `checkScreen` says what is wrong. */
const showInput = z.unknown().meta({
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: SCREEN_LIMITS.title },
    root: z.toJSONSchema(screenDraftSchema, { io: 'input' }).properties?.root,
  },
  required: ['title', 'root'],
  additionalProperties: false,
});

/** The issues of a screen for the person of `ctx`, and the screen when there are none. */
async function judged(
  ctx: ScreenContext,
  given: unknown,
): Promise<{ screen: ScreenDoc } | { issues: ScreenIssue[] }> {
  // The title asked for below and the one in the screen are then the same.
  const input = plainJson(given);
  const checked = checkScreen(ctx, input);
  // A screen may be without a title once it is cut for others, not when it is made.
  if (isObject(input) && input.title === '') {
    const others = 'issues' in checked ? checked.issues : [];
    return { issues: [{ path: 'title', code: 'shape' }, ...others] };
  }
  if ('issues' in checked) return checked;
  const { issues } = await probeScreen(ctx, checked.screen);
  return issues.length > 0 ? { issues } : checked;
}

const notShown = (run: ScreenRun, issues: readonly ScreenIssue[]) => {
  const triesLeft = TRIES_MAX - run.tries;
  return {
    shown: false,
    issues: issues.map(({ path, code }) => ({ path, code })),
    triesLeft,
    ...(triesLeft === 0 && {
      note: run.screen
        ? 'No tries left. The person sees the screen shown before. Answer in text now.'
        : 'No tries left and no screen is shown. Answer in text now.',
    }),
  };
};

/** The try that made the screen of a run: tries of one model step may end in any order. */
const shownBy = new WeakMap<ScreenRun, number>();

const showScreen: ScreenTool<unknown> = {
  description: [
    `Shows the person a screen: a title (1 to ${SCREEN_LIMITS.title} characters) and one root block. Answers shown true, or shown false with issues, each a path in the screen and a code. Repair the screen and call again while triesLeft is above 0; the last screen shown replaces the one before.`,
    'Codes: shape (not the form of a screen), too_many_blocks, too_deep, too_large (over a limit), block (not a block of get_blocks), slots (children or slots the block does not hold), settings (against the schema of the block), filter (not a valid filter for this record type), field_type (a field of a type that does not fit here), not_available (no such record type, field or record for this person), query_refused (the query cannot be run: use another field, sort or filter), too_slow (filter more narrowly or show less).',
    'In a path tab1, tab2 are the tabs in their order.',
  ].join('\n'),
  inputSchema: showInput,
  execute: async (input, { ctx, run }) => {
    if (run.tries >= TRIES_MAX) return notShown(run, []);
    // Counted before anything is awaited: the calls of one model step run at the same time.
    run.tries += 1;
    const thisTry = run.tries;
    const result = await judged(ctx, input);
    if ('issues' in result) return notShown(run, result.issues);
    if (thisTry > (shownBy.get(run) ?? 0)) {
      run.screen = result.screen;
      shownBy.set(run, thisTry);
    }
    return { shown: true };
  },
};

export const screenTools = { get_blocks: getBlocks, show_screen: showScreen };
