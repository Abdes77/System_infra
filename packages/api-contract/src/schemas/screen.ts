// A screen: a title and a tree of blocks that only show, as data (docs/ARCHITECTURE.md; the
// assistant makes one, a person may keep or share it, the browser draws it). Shape and limits
// only: whether a block is offered, what its settings hold and what the caller may see is judged
// by `checkScreen` on the server. Browser-safe: the subpath `@erp/api-contract/screen` loads this
// file without the rest of the contract.
//
// The issues of a refused input go back to the caller, so they are neutral: every one is
// `{ path, message: <ScreenShapeCode> }`, without a member's name or a value of the document, and
// a path stops at `slots`, because a slot's name is the writer's text.
import { BLOCK_TYPE_PATTERN, type BlockNode, ID_PATTERN, SLOT_PATTERN } from '@erp/config';
import { z } from 'zod';

/** The block types a screen may hold. The schema takes any type of the pattern: see `checkScreen`. */
export const SCREEN_BLOCKS = [
  'figure',
  'chart',
  'list',
  'board',
  'calendar',
  'detail',
  'text',
  'tabs',
] as const;
export type ScreenBlockType = (typeof SCREEN_BLOCKS)[number];

/** The root is depth 1; `bytes` counts the UTF-8 of the document's JSON. */
export const SCREEN_LIMITS = { blocks: 12, depth: 4, bytes: 32_768, title: 120 } as const;

export interface ScreenDoc {
  format: 1;
  title: string;
  root: BlockNode;
}

/** A node as a model writes it: the server makes the id and knows the version. */
export interface ScreenDraftNode
  extends Pick<BlockNode, 'type' | 'settings'>,
    Partial<Pick<BlockNode, 'id' | 'v'>> {
  children?: ScreenDraftNode[];
  slots?: Record<string, ScreenDraftNode[]>;
}
export interface ScreenDraft {
  format?: 1;
  title: string;
  root: ScreenDraftNode;
}

/** The messages of the issues; `shape` is everything that is not about a limit of the tree. */
export type ScreenShapeCode = 'shape' | 'too_many_blocks' | 'too_deep' | 'too_large';

/** More issues than this say nothing new; a refused document may hold thousands of faults. */
const ISSUES_MAX = 20;

/**
 * The schema of a node at `depth`, with one schema below it per depth and no `z.lazy`: a document
 * of any depth is walked `SCREEN_LIMITS.depth` levels deep and no further.
 */
function nodeAt(depth: number, draft: boolean): z.ZodType {
  const id = z.string().regex(ID_PATTERN);
  const v = z.int().min(1);
  const below =
    depth < SCREEN_LIMITS.depth
      ? z.array(nodeAt(depth + 1, draft))
      : z.array(z.unknown()).max(0, 'too_deep' satisfies ScreenShapeCode);
  return z.strictObject({
    id: draft ? id.optional() : id,
    type: z.string().regex(BLOCK_TYPE_PATTERN),
    v: draft ? v.optional() : v,
    settings: z.record(z.string(), z.unknown()),
    children: below.optional(),
    slots: z.record(z.string().regex(SLOT_PATTERN), below).optional(),
  });
}

const documentOf = (draft: boolean) =>
  z.strictObject({
    format: draft ? z.literal(1).optional() : z.literal(1),
    title: z.string().max(SCREEN_LIMITS.title),
    root: nodeAt(1, draft),
  });

/** What the size says of `input`; any error of `JSON.stringify` is a refusal. */
function sizeIssue(input: unknown): ScreenShapeCode | null {
  let json: string | undefined;
  try {
    json = JSON.stringify(input);
  } catch (e) {
    // A `RangeError` is a document deeper than the stack; a cycle or a `BigInt` is no JSON.
    return e instanceof RangeError ? 'too_deep' : 'shape';
  }
  if (json === undefined) return 'shape';
  const { bytes } = SCREEN_LIMITS;
  return json.length > bytes || new TextEncoder().encode(json).length > bytes ? 'too_large' : null;
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** The nodes of a document, whatever else is wrong with it; it stops at one more than allowed. */
function rawNodes(input: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const stack: unknown[] = isObject(input) ? [input.root] : [];
  while (stack.length > 0 && out.length <= SCREEN_LIMITS.blocks) {
    const node = stack.pop();
    if (!isObject(node)) continue;
    out.push(node);
    const lists = [node.children, ...(isObject(node.slots) ? Object.values(node.slots) : [])];
    for (const list of lists) if (Array.isArray(list)) for (const n of list) stack.push(n);
  }
  return out;
}

/** The path of a zod issue up to `slots`: what follows is a name the writer chose. */
function fixedPath(path: PropertyKey[]): PropertyKey[] {
  const at = path.indexOf('slots');
  return at < 0 ? path : path.slice(0, at + 1);
}

/**
 * `document` as a schema whose issues are neutral. Zod's own issues name an unknown member in
 * `keys` whatever message they are given, so they are read here and never handed on. The size
 * comes first and alone: it bounds the work of everything after it.
 */
function neutral<T>(document: z.ZodType): z.ZodType<T> {
  const { $schema, ...description } = z.toJSONSchema(document, { io: 'input' });
  const judged = z.unknown().superRefine((input, ctx) => {
    const seen = new Set<string>();
    const refuse = (path: PropertyKey[], message: ScreenShapeCode) => {
      const key = JSON.stringify([path, message]);
      if (seen.has(key) || seen.size >= ISSUES_MAX) return;
      seen.add(key);
      ctx.addIssue({ code: 'custom', path, message });
    };
    const size = sizeIssue(input);
    if (size) return refuse([], size);
    const nodes = rawNodes(input);
    if (nodes.length > SCREEN_LIMITS.blocks) refuse([], 'too_many_blocks');
    // Zod's record passes over a slot of this name without a word.
    if (nodes.some((n) => isObject(n.slots) && Object.hasOwn(n.slots, '__proto__'))) {
      refuse(['root'], 'shape');
    }
    for (const issue of document.safeParse(input).error?.issues ?? []) {
      refuse(fixedPath(issue.path), issue.message === 'too_deep' ? 'too_deep' : 'shape');
    }
  });
  // The description is what `contractToJson` writes for a contract that uses the schema.
  return judged.meta(description) as unknown as z.ZodType<T>;
}

/** A stored screen: `format`, and `id` and `v` of every node, are there. */
export const screenSchema: z.ZodType<ScreenDoc> = neutral<ScreenDoc>(documentOf(false));
/** A screen as a model writes it: `format`, and `id` and `v` of a node, may be missing. */
export const screenDraftSchema: z.ZodType<ScreenDraft> = neutral<ScreenDraft>(documentOf(true));
