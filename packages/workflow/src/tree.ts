// `treeIssues`: every way a workflow body breaks the format (docs/design/part-08.md 2.18, 2.19,
// 4.2a). First the shape (`workflowInputSchema`); only a body of the right shape is checked as a
// tree (ids, branches, reachability, names, trigger events). Each issue is `{ path, code }`;
// the editor shows it at its path and T08C maps the code to a configuration issue, so both are
// exact and stable. No `message` text.
import type { z } from 'zod';
import { workflowInputSchema } from './schema.ts';
import { defOf, scopesOf, stepTargets } from './scope.ts';
import { authorTextIssues, templateIssues } from './template.ts';
import { triggerTypeOf } from './trigger.ts';
import type { ScopeEntry, Step, WorkflowBody, WorkflowIssue } from './types.ts';

// The members naming a step live with the scope, which needs them too; kept here for the tree's
// readers.
export { STEP_MEMBERS, stepTargets } from './scope.ts';

/** Names a `saveAs` may not take: the scope's own entries and `id`. */
export const RESERVED_NAMES: ReadonlySet<string> = new Set(['old', 'input', 'trigger_user', 'id']);

/** The schedule members whose issues are `invalid_schedule`. */
const SCHEDULE_MEMBERS = new Set(['minute', 'hour', 'weekday', 'monthDay', 'timeZone']);

type Path = readonly PropertyKey[];

/** Whether `path` is one of the names of the name list (they share one pattern). */
function isNamePath(p: Path, code: string): boolean {
  if (p[0] === 'trigger') {
    return code === 'invalid_format' && p.length === 4 && p[1] === 'inputs' && p[3] === 'name';
  }
  if (p[0] !== 'steps') return false;
  if (p.length === 4 && p[2] === 'input') return code === 'invalid_key';
  if (code !== 'invalid_format') return false;
  if (p.length === 3) return p[2] === 'saveAs' || p[2] === 'operation';
  if (p.length === 4) {
    return (p[2] === 'target' && p[3] === 'name') || (p[2] === 'record' && p[3] === 'var');
  }
  return p.length === 5 && p[2] === 'outputs' && p[4] === 'name';
}

/** The code of a zod issue of the shape; the first rule that matches wins. */
function shapeCode(issue: z.core.$ZodIssue, p: Path): string {
  if (p.length === 2 && p[0] === 'trigger' && SCHEDULE_MEMBERS.has(String(p[1]))) {
    return 'invalid_schedule';
  }
  if (issue.code === 'too_big' && p.length === 1 && p[0] === 'steps') return 'too_many_steps';
  if (isNamePath(p, issue.code)) return 'invalid_name';
  if (issue.code === 'too_big') return 'too_large';
  if (issue.code === 'custom' && issue.params?.code === 'too_large') return 'too_large';
  return 'invalid_shape';
}

/** `steps.<index>` becomes `steps.<step id>` when that element of the input has a string id. */
function joinPath(input: unknown, p: Path): string {
  const parts = p.map(String);
  if (p[0] === 'steps' && typeof p[1] === 'number' && isRecord(input)) {
    const steps = input.steps;
    const step = Array.isArray(steps) ? steps[p[1]] : undefined;
    if (isRecord(step) && typeof step.id === 'string') parts[1] = step.id;
  }
  return parts.join('.');
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The issues of the shape: an unknown member is one issue per key. */
function shapeIssues(input: unknown, issues: readonly z.core.$ZodIssue[]): WorkflowIssue[] {
  return issues.flatMap((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => {
        const p = [...issue.path, key];
        return { path: joinPath(input, p), code: shapeCode(issue, p) };
      });
    }
    return [{ path: joinPath(input, issue.path), code: shapeCode(issue, issue.path) }];
  });
}

/**
 * The issues of a body of the right shape: ids, the tree, names and trigger events (unsorted).
 * Package-internal; the editor model (`src/editor/tree.ts`) reads the tree codes of its input.
 */
export function bodyIssues(body: WorkflowBody): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];
  const at = (path: string, code: string) => issues.push({ path, code });

  // Ids: a step whose id occurs earlier is a duplicate.
  const ids = new Set<string>();
  for (const step of body.steps) {
    if (ids.has(step.id)) at(`steps.${step.id}`, 'duplicate_step');
    ids.add(step.id);
  }

  // Targets: the first member naming a step is its parent; every later one, and a step naming
  // itself, is a second way in.
  const parent = new Set<string>();
  const edges = new Map<string, string[]>();
  const visit = (path: string, target: string, owner: string | null) => {
    if (!ids.has(target)) return at(path, 'unknown_step');
    if (target === owner || parent.has(target)) return at(path, 'step_reached_twice');
    parent.add(target);
  };
  if (body.start !== undefined) visit('start', body.start, null);
  for (const step of body.steps) {
    for (const [member, target] of stepTargets(step)) {
      visit(`steps.${step.id}.${member}`, target, step.id);
      edges.set(step.id, [...(edges.get(step.id) ?? []), target]);
    }
  }

  // Reachability from `start`.
  if (body.start === undefined) {
    if (body.steps.length > 0) at('start', 'start_missing');
  } else {
    const reached = new Set<string>();
    const queue = ids.has(body.start) ? [body.start] : [];
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      if (reached.has(id)) continue;
      reached.add(id);
      queue.push(...(edges.get(id) ?? []).filter((t) => ids.has(t) && !reached.has(t)));
    }
    for (const step of body.steps) {
      if (!reached.has(step.id)) at(`steps.${step.id}`, 'unreachable_step');
    }
  }

  // Names: reserved names, a `saveAs` used before, a connector output named `status`.
  const saved = new Set<string>();
  for (const step of body.steps) {
    if ('saveAs' in step && step.saveAs !== undefined) {
      if (RESERVED_NAMES.has(step.saveAs)) at(`steps.${step.id}.saveAs`, 'invalid_name');
      else if (saved.has(step.saveAs)) at(`steps.${step.id}.saveAs`, 'name_taken');
      saved.add(step.saveAs);
    }
    if (step.type === 'callConnector') {
      for (const [i, output] of (step.outputs ?? []).entries()) {
        if (output.name === 'status') at(`steps.${step.id}.outputs.${i}.name`, 'name_taken');
      }
    }
  }

  // Trigger: `deleted` fires alone.
  const trigger = body.trigger;
  if (trigger.kind === 'record' && trigger.on.includes('deleted') && trigger.on.length > 1) {
    at('trigger.on', 'deleted_alone');
  }

  // Texts: templates parse, author texts hold no formula and no unknown `{word}`.
  for (const step of body.steps) {
    for (const t of defOf(step.type)?.templates(step) ?? []) {
      for (const [lang, text] of Object.entries(t.text)) {
        const path = `${t.path}.${lang}`;
        issues.push(
          ...(t.kind === 'template' ? templateIssues(text, path) : authorTextIssues(text, path)),
        );
      }
    }
  }

  // Record names: a record a step updates or notifies about exists where the step runs.
  const scopeOf = scopesOf(body);
  for (const step of body.steps) {
    const named = namedRecord(step);
    if (named === undefined) continue;
    const known =
      named.var === undefined
        ? triggerTypeOf(body.trigger) !== undefined
        : savedRecord(scopeOf(step.id), named.var);
    if (!known) at(`steps.${step.id}.${named.member}`, 'unknown_name');
  }
  return issues;
}

/**
 * The record an updateRecord (`target`) or notify (`record`) step names other than by formula:
 * the trigger record (no `var`) or a variable.
 */
export function namedRecord(step: Step): { member: string; var?: string } | undefined {
  if (step.type === 'updateRecord') {
    if (step.target.kind === 'trigger') return { member: 'target' };
    if (step.target.kind === 'var') return { member: 'target', var: step.target.name };
  }
  if (step.type === 'notify' && step.record !== undefined) {
    return step.record === 'trigger'
      ? { member: 'record' }
      : { member: 'record', var: step.record.var };
  }
  return undefined;
}

/** Whether `name` is a record saved by a step above (an entry of kind `record` with `from`). */
export const savedRecord = (scope: ScopeEntry[], name: string): boolean =>
  scope.some((e) => e.kind === 'record' && e.name === name && 'from' in e);

/** Path, then code, then `from` (an issue without `from` first); code-unit order. */
export function compareIssues(a: WorkflowIssue, b: WorkflowIssue): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return (a.from ?? -1) - (b.from ?? -1);
}

/**
 * Every way `body` (any JSON value) breaks the format, sorted; `[]` for a valid body. While the
 * shape fails only the shape issues are returned. Never throws.
 */
export function treeIssues(body: unknown): WorkflowIssue[] {
  let issues: WorkflowIssue[];
  try {
    const parsed = workflowInputSchema.safeParse(body);
    issues = parsed.success ? bodyIssues(parsed.data) : shapeIssues(body, parsed.error.issues);
  } catch {
    // Only a value that is not JSON (a throwing getter, a proxy) gets here.
    issues = [{ path: '', code: 'invalid_shape' }];
  }
  return issues.sort(compareIssues);
}
