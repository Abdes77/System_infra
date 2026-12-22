// The step tree's edit model (step T08DS01, docs/design/part-08.md 2.18, 2.19, 4.2a, 4.4): the
// lanes the "Step tree" screen draws and the edits it calls. Pure and browser-safe. The promise:
// an edit that succeeds on a body whose `treeIssues` is `[]` returns a body whose `treeIssues` is
// `[]`; an edit that cannot keep it is refused with a reason and changes nothing. The edits are
// correct by construction and never check their own result.
//
// A lane is a chain of `next`: the top lane runs from `start`, a branch lane from a branching
// step's outcome member. A branching step has no `next`, so it is always the last card of its
// lane. Which types branch comes from `outcomesOf`; which members link from `STEP_MEMBERS`.
import { WORKFLOW_LIMITS } from '../limits.ts';
import { outcomesOf, type StepOutcome } from '../next.ts';
import { workflowBodySchema } from '../schema.ts';
import { defOf, STEP_MEMBERS, scopesOf, triggerScope } from '../scope.ts';
import { authorTextIssues, templateIssues } from '../template.ts';
import { bodyIssues, namedRecord, RESERVED_NAMES, savedRecord } from '../tree.ts';
import { triggerTypeOf } from '../trigger.ts';
import type { ScopeEntry, Step, WorkflowBody } from '../types.ts';

/** The member a lane hangs on: `start` for the top lane, else a branching step's outcome. */
export type WorkflowTreeLaneMember = 'start' | Exclude<StepOutcome, 'next'>;

/** A step as drawn: its lanes are `[]` for a linear step, every outcome lane of a branching one. */
export interface WorkflowTreeCard {
  id: string;
  type: Step['type'];
  lanes: WorkflowTreeLane[];
}

export interface WorkflowTreeLane {
  /** The branching step; `null` for the top lane. */
  owner: string | null;
  /** `start` exactly when `owner` is `null`. */
  member: WorkflowTreeLaneMember;
  cards: WorkflowTreeCard[];
  /** A step may be added at the end: the last card is not branching. */
  open: boolean;
}

/** A place in a lane: before `cards[index]`, or at the end when `index` is `cards.length`. */
export interface WorkflowTreePosition {
  owner: string | null;
  member: WorkflowTreeLaneMember;
  index: number;
}

export type WorkflowTreeRefusal =
  | 'not_a_tree'
  | 'unknown_step'
  | 'unknown_lane'
  | 'bad_position'
  | 'lane_closed'
  | 'too_many_steps'
  | 'duplicate_step'
  | 'invalid_step'
  | 'name_taken'
  | 'unknown_name'
  | 'name_in_use'
  | 'at_edge'
  | 'branch_last';

type Refused = { ok: false; reason: WorkflowTreeRefusal; steps?: string[] };

export type WorkflowTreeResult = { ok: true; body: WorkflowBody; removed: string[] } | Refused;

/** The `treeIssues` codes that make a body no tree; other issues do not stop an edit. */
const TREE_CODES: ReadonlySet<string> = new Set([
  'duplicate_step',
  'unknown_step',
  'step_reached_twice',
  'unreachable_step',
  'start_missing',
]);

const refuse = (reason: WorkflowTreeRefusal, steps?: string[]): Refused =>
  steps === undefined ? { ok: false, reason } : { ok: false, reason, steps };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The outcome lanes of a step type: `[]` for a linear type (its outcomes are `next` only). */
const laneMembersOf = (type: Step['type']): Exclude<StepOutcome, 'next'>[] =>
  outcomesOf(type).filter((o): o is Exclude<StepOutcome, 'next'> => o !== 'next');

const isBranching = (step: Step): boolean => laneMembersOf(step.type).length > 0;

/** The step a member of `step` names, if any. */
const linkOf = (step: Step, member: string): string | undefined => {
  const target = (step as unknown as Record<string, unknown>)[member];
  return typeof target === 'string' ? target : undefined;
};

/** The `saveAs` of a step, if any. */
const saveAsOf = (step: Step): string | undefined =>
  'saveAs' in step && typeof step.saveAs === 'string' ? step.saveAs : undefined;

/** A lane of the index: its cards as step ids. */
interface Lane {
  owner: string | null;
  member: WorkflowTreeLaneMember;
  ids: string[];
}

/** The tree of a body: steps by id, lanes by owner and member, and where each step sits. */
interface TreeIndex {
  byId: Map<string, Step>;
  top: Lane;
  lanes: Map<string, Lane>;
  at: Map<string, { lane: Lane; index: number }>;
}

const laneKey = (owner: string | null, member: string): string =>
  owner === null ? 'start' : `${owner}\u0000${member}`;

/** Walks from `start`, each step once (the first step of an id; unknown targets end a lane). */
function indexOf(body: WorkflowBody): TreeIndex {
  const byId = new Map<string, Step>();
  const steps: unknown[] = Array.isArray(body.steps) ? body.steps : [];
  for (const step of steps) {
    if (isRecord(step) && typeof step.id === 'string' && !byId.has(step.id)) {
      byId.set(step.id, step as unknown as Step);
    }
  }
  const lanes = new Map<string, Lane>();
  const at = new Map<string, { lane: Lane; index: number }>();
  const walk = (owner: string | null, member: WorkflowTreeLaneMember, first: unknown): Lane => {
    const lane: Lane = { owner, member, ids: [] };
    lanes.set(laneKey(owner, member), lane);
    let id = typeof first === 'string' ? first : undefined;
    while (id !== undefined) {
      const step = byId.get(id);
      if (step === undefined || at.has(id)) break;
      at.set(id, { lane, index: lane.ids.length });
      lane.ids.push(id);
      const members = laneMembersOf(step.type);
      if (members.length > 0) {
        for (const m of members) walk(step.id, m, linkOf(step, m));
        break;
      }
      id = linkOf(step, 'next');
    }
    return lane;
  };
  const top = walk(null, 'start', body.start);
  return { byId, top, lanes, at };
}

/** The steps of a lane from `from` on, each followed by the steps of its lanes (depth first). */
function stepsFrom(tree: TreeIndex, lane: Lane, from: number): string[] {
  return lane.ids.slice(from).flatMap((id) => {
    const step = tree.byId.get(id) as Step;
    return [
      id,
      ...laneMembersOf(step.type).flatMap((m) => {
        const sub = tree.lanes.get(laneKey(id, m));
        return sub === undefined ? [] : stepsFrom(tree, sub, 0);
      }),
    ];
  });
}

/**
 * The top lane of `body`, nested. A broken body gives what is reachable from `start`, each step
 * once.
 */
export function workflowTreeLanes(body: WorkflowBody): WorkflowTreeLane {
  const tree = indexOf(body);
  const draw = (lane: Lane): WorkflowTreeLane => {
    const cards = lane.ids.map((id): WorkflowTreeCard => {
      const step = tree.byId.get(id) as Step;
      return {
        id,
        type: step.type,
        lanes: laneMembersOf(step.type).map((m) => draw(tree.lanes.get(laneKey(id, m)) as Lane)),
      };
    });
    const last = cards[cards.length - 1];
    return {
      owner: lane.owner,
      member: lane.member,
      cards,
      open: last === undefined || last.lanes.length === 0,
    };
  };
  return draw(tree.top);
}

/** The tree of an edit's input, or `not_a_tree` when the shape fails or a tree code is present. */
function treeOf(body: WorkflowBody): { ok: true; tree: TreeIndex } | Refused {
  try {
    const parsed = workflowBodySchema.safeParse(body);
    if (!parsed.success) return refuse('not_a_tree');
    if (bodyIssues(parsed.data).some((i) => TREE_CODES.has(i.code))) return refuse('not_a_tree');
  } catch {
    // Only a value that is not JSON (a throwing getter, a proxy) gets here.
    return refuse('not_a_tree');
  }
  return { ok: true, tree: indexOf(body) };
}

/** The member naming the card at `index` of `lane` (or the place there): `owner` `null` is `start`. */
const linkBefore = (lane: Lane, index: number): { owner: string | null; member: string } =>
  index > 0 ? { owner: lane.ids[index - 1] as string, member: 'next' } : lane;

/** The changes of an edit: new copies of the steps it relinks; the input stays as it is. */
class Draft {
  private start: string | undefined;
  private readonly changed = new Map<string, Record<string, unknown>>();

  constructor(
    private readonly body: WorkflowBody,
    private readonly tree: TreeIndex,
  ) {
    this.start = body.start;
  }

  /** Points the member `member` of `owner` (`start` when `owner` is `null`) at `target`. */
  link(owner: string | null, member: string, target: string | undefined): void {
    if (owner === null) {
      this.start = target;
      return;
    }
    let step = this.changed.get(owner);
    if (step === undefined) {
      step = { ...(this.tree.byId.get(owner) as Step) };
      this.changed.set(owner, step);
    }
    if (target === undefined) delete step[member];
    else step[member] = target;
  }

  /** The new body: `steps` in their order, `removed` filtered out, `added` appended. */
  finish(added?: Step, removed?: ReadonlySet<string>): WorkflowBody {
    const steps = this.body.steps
      .filter((s) => removed === undefined || !removed.has(s.id))
      .map((s) => (this.changed.get(s.id) as Step | undefined) ?? s);
    if (added !== undefined) steps.push(added);
    const { start: _start, steps: _steps, ...rest } = this.body;
    return { ...rest, ...(this.start === undefined ? {} : { start: this.start }), steps };
  }
}

/** The scope a step inserted at `index` of `lane` sees. */
function scopeAtPlace(
  body: WorkflowBody,
  tree: TreeIndex,
  lane: Lane,
  index: number,
): ScopeEntry[] {
  const above = index > 0 ? (lane.ids[index - 1] as string) : lane.owner;
  if (above === null) return triggerScope(body.trigger);
  const step = tree.byId.get(above) as Step;
  const declared = defOf(step.type)?.declares?.(step);
  return [...scopesOf(body)(above), ...(declared ? [declared] : [])];
}

/** Whether a step's own texts hold a template or author-text issue. */
function textIssues(step: Step): boolean {
  return (defOf(step.type)?.templates(step) ?? []).some((t) =>
    Object.entries(t.text).some(
      ([lang, text]) =>
        (t.kind === 'template'
          ? templateIssues(text, `${t.path}.${lang}`)
          : authorTextIssues(text, `${t.path}.${lang}`)
        ).length > 0,
    ),
  );
}

/**
 * Inserts `step` at `at`. Its link members are dropped and set: a linear step takes the place of
 * `cards[index]` and names it in `next`; a branching step takes the place and the cards from
 * `index` on hang under its first lane. The step is appended to `body.steps`.
 */
export function workflowTreeInsert(
  body: WorkflowBody,
  at: WorkflowTreePosition,
  step: Step,
): WorkflowTreeResult {
  const input = treeOf(body);
  if (!input.ok) return input;
  const { tree } = input;
  const lane =
    isRecord(at) && (at.owner === null ? at.member === 'start' : typeof at.owner === 'string')
      ? tree.lanes.get(laneKey(at.owner, String(at.member)))
      : undefined;
  if (lane === undefined) return refuse('unknown_lane');
  const index = at.index;
  if (!Number.isInteger(index) || index < 0 || index > lane.ids.length) {
    return refuse('bad_position');
  }
  const last = lane.ids[lane.ids.length - 1];
  if (index === lane.ids.length && last !== undefined && isBranching(tree.byId.get(last) as Step)) {
    return refuse('lane_closed');
  }
  if (body.steps.length >= WORKFLOW_LIMITS.steps) return refuse('too_many_steps');

  // The step's own content, by the format's own checks.
  if (!isRecord(step)) return refuse('invalid_step');
  const own: Record<string, unknown> = { ...step };
  for (const m of STEP_MEMBERS) delete own[m];
  const def = typeof own.type === 'string' ? defOf(own.type) : undefined;
  if (def === undefined || !def.schema.safeParse(own).success) return refuse('invalid_step');
  const placed = own as unknown as Step;
  if (tree.byId.has(placed.id)) return refuse('duplicate_step');
  const saveAs = saveAsOf(placed);
  if (saveAs !== undefined && RESERVED_NAMES.has(saveAs)) return refuse('invalid_step');
  if (placed.type === 'callConnector' && (placed.outputs ?? []).some((o) => o.name === 'status')) {
    return refuse('invalid_step');
  }
  if (textIssues(placed)) return refuse('invalid_step');
  if (saveAs !== undefined && body.steps.some((s) => saveAsOf(s) === saveAs)) {
    return refuse('name_taken');
  }
  const named = namedRecord(placed);
  if (named !== undefined) {
    const known =
      named.var === undefined
        ? triggerTypeOf(body.trigger) !== undefined
        : savedRecord(scopeAtPlace(body, tree, lane, index), named.var);
    if (!known) return refuse('unknown_name');
  }

  const draft = new Draft(body, tree);
  const old = lane.ids[index];
  if (old !== undefined) {
    const members = laneMembersOf(placed.type);
    own[members[0] ?? 'next'] = old;
  }
  const before = linkBefore(lane, index);
  draft.link(before.owner, before.member, placed.id);
  return { ok: true, body: draft.finish(placed), removed: [] };
}

/**
 * Swaps step `stepId` with its neighbour in its lane (never across lanes); only links change.
 * Refused: `at_edge` when there is no neighbour, `branch_last` when either card branches,
 * `name_in_use` when the lower card names the upper card's `saveAs`.
 */
export function workflowTreeMove(
  body: WorkflowBody,
  stepId: string,
  direction: 'up' | 'down',
): WorkflowTreeResult {
  const input = treeOf(body);
  if (!input.ok) return input;
  const { tree } = input;
  const place = tree.at.get(stepId);
  if (place === undefined) return refuse('unknown_step');
  if (direction !== 'up' && direction !== 'down') return refuse('bad_position');
  const { lane, index } = place;
  const upperAt = direction === 'up' ? index - 1 : index;
  if (upperAt < 0 || upperAt + 1 >= lane.ids.length) return refuse('at_edge');
  const upper = tree.byId.get(lane.ids[upperAt] as string) as Step;
  const lower = tree.byId.get(lane.ids[upperAt + 1] as string) as Step;
  if (isBranching(upper) || isBranching(lower)) return refuse('branch_last');
  const saved = saveAsOf(upper);
  if (saved !== undefined && namedRecord(lower)?.var === saved) {
    return refuse('name_in_use', [lower.id]);
  }
  const draft = new Draft(body, tree);
  const before = linkBefore(lane, upperAt);
  draft.link(before.owner, before.member, lower.id);
  draft.link(lower.id, 'next', upper.id);
  draft.link(upper.id, 'next', linkOf(lower, 'next'));
  return { ok: true, body: draft.finish(), removed: [] };
}

/** The removal's preview, plus where the step sits; nothing changes. */
function removalOf(
  tree: TreeIndex,
  stepId: string,
): { ok: true; removed: string[]; lane: Lane; index: number } | Refused {
  const place = tree.at.get(stepId);
  if (place === undefined) return refuse('unknown_step');
  const { lane, index } = place;
  const step = tree.byId.get(stepId) as Step;
  if (isBranching(step)) return { ok: true, removed: stepsFrom(tree, lane, index), lane, index };
  const saved = saveAsOf(step);
  if (saved !== undefined) {
    const users = stepsFrom(tree, lane, index + 1).filter(
      (id) => namedRecord(tree.byId.get(id) as Step)?.var === saved,
    );
    if (users.length > 0) return refuse('name_in_use', users);
  }
  return { ok: true, removed: [stepId], lane, index };
}

/**
 * What removing `stepId` takes away (the confirmation's count): the step alone for a linear step,
 * the step and every step of its lanes (depth first) for a branching one. Nothing changes.
 */
export function workflowTreeRemoval(
  body: WorkflowBody,
  stepId: string,
): { ok: true; removed: string[] } | Refused {
  const input = treeOf(body);
  if (!input.ok) return input;
  const removal = removalOf(input.tree, stepId);
  return removal.ok ? { ok: true, removed: removal.removed } : removal;
}

/**
 * Removes `stepId`. A linear step's predecessor is relinked to its `next` (or loses the member);
 * a branching step goes with every step of its lanes. `name_in_use` when a step that stays below
 * a linear step names its `saveAs`.
 */
export function workflowTreeRemove(body: WorkflowBody, stepId: string): WorkflowTreeResult {
  const input = treeOf(body);
  if (!input.ok) return input;
  const { tree } = input;
  const removal = removalOf(tree, stepId);
  if (!removal.ok) return removal;
  const step = tree.byId.get(stepId) as Step;
  const draft = new Draft(body, tree);
  const before = linkBefore(removal.lane, removal.index);
  draft.link(before.owner, before.member, isBranching(step) ? undefined : linkOf(step, 'next'));
  return {
    ok: true,
    body: draft.finish(undefined, new Set(removal.removed)),
    removed: removal.removed,
  };
}
