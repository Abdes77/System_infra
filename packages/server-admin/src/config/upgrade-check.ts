// The workflow checks of a template upgrade and of `upgrades.rollback` (T08ES18b, closing T08C's
// open point 3 and finding F-21; design part 8, 2.25 as the owner changed it on 11 December 2026;
// configuration.md §7.15, §10.7). An upgrade has no author, so what each workflow is judged against
// is what it ran as before the write: a workflow the tenant holds (it or its service role) and that
// the write makes new or changes may run as no more than it did. Staff's work alone (a template
// workflow on a template role the tenant has no entry for) is not judged, nor is what the
// template's own version of a workflow gives, except a widened role; that version speaks for a run
// as the triggering user only when it runs as that user too, and only at a step (or trigger) the
// tenant left as the template has it. A body that was switched off covers nothing, because publishing
// never judged it (both TUI04S01c). Built on the publish check's helpers (`@erp/server`,
// `publish-check.ts`). Pure: no I/O; the stacks are not changed.
import { isDeepStrictEqual } from 'node:util';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigIssue,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  type LiveObject,
  toSchemaView,
  workflowFormulaIssues,
} from '@erp/config';
import { buildAccessPolicy, type CoverIssue, coverIssues, grantsOf } from '@erp/permissions';
import {
  conditionIssues,
  entryIds,
  hiddenFor,
  hiddenNames,
  type PublishHolder,
  roleDefOf,
  roleDiffers,
  rolePersonReads,
  type TriggerReadIssue,
  type TriggerWriteIssue,
  WORKFLOWS_ACTIVE_KEY,
  type WorkflowName,
  type WorkflowRead,
  type WorkflowWrite,
  workflowNames,
  workflowReads,
  workflowWrites,
} from '@erp/server';

export interface WorkflowUpgradeInput {
  /** The published stack. */
  before: ConfigStack;
  /** The stack the upgrade or rollback makes live. */
  after: ConfigStack;
  /** `workflowsActiveOf(<the tenant's limits>)`. */
  activeLimit: number;
}

type LiveWorkflow = LiveObject<'workflow'>;
type LiveRole = LiveObject<'role'>;

const byId = <K extends LiveObject['kind']>(
  effective: EffectiveConfig,
  kind: K,
): Map<string, Extract<LiveObject, { kind: K }>> =>
  new Map(
    effective.objects
      .filter((o): o is Extract<LiveObject, { kind: K }> => o.kind === kind)
      .map((o) => [o.id, o]),
  );

/** The user id `coverIssues` builds a role with, so that an unchanged role covers itself. */
const ROLE_USER_ID = '00000000-0000-7000-8000-000000000000';

/** The rights of nobody: what a workflow on a role that was not live before is judged against. */
const NOBODY: PublishHolder = { policy: { types: {} }, grants: grantsOf([]) };

/**
 * The rights a role gave before the write: the holder of a workflow that runs as it. `schema` is
 * the schema of `before`, the stack the role is live in, which expands its tag rules.
 */
const holderOf = (
  role: LiveRole | undefined,
  schema: () => ReturnType<typeof toSchemaView>,
): PublishHolder => {
  if (role === undefined) return NOBODY;
  const def = roleDefOf(role, schema());
  return { policy: buildAccessPolicy([def], { id: ROLE_USER_ID }), grants: grantsOf([def]) };
};

/** A formula issue as the message of `invalid_formula` keeps it, for comparing. */
const formulaKey = (i: { path: string; code: string; from?: number; to?: number }): string =>
  JSON.stringify([i.path, i.code, i.from ?? null, i.to ?? null]);

/** A name compared by its record type and field, never by its path. */
const nameKey = (n: WorkflowName): string => JSON.stringify([n.typeId, n.fieldId ?? null]);

/**
 * A write compared by action, record type and field, never by step id or path. An `update` whose
 * type is not known has no key: it is never covered.
 */
const writeKey = (w: WorkflowWrite): string | null => {
  if ('action' in w) {
    if (w.typeId === undefined) return null;
    return JSON.stringify(['action', w.action, w.typeId]);
  }
  return JSON.stringify(['field', w.typeId, w.field]);
};

/** A read compared by record type and field, never by path (T08E merge-check D1). */
const readKey = (r: WorkflowRead): string => JSON.stringify([r.typeId, r.fieldId]);

/** `key` within the part of the body it stands in: how the template's own version is compared. */
const inPart = (part: string, key: string): string => JSON.stringify([part, key]);
const partReadKey = (r: WorkflowRead): string => inPart(partOf(r.path), readKey(r));

/** The part of a body that is no step. */
const TRIGGER_PART = 'trigger';

/** The part of a workflow body a path is in: the id of its step, else the trigger. */
const partOf = (path: string): string => {
  const [member, stepId] = path.split('.');
  return member === 'steps' && stepId !== undefined ? stepId : TRIGGER_PART;
};

/**
 * The parts of `body` that stand exactly as in `staffs`, the template's own version of it: the
 * trigger, and each step by its id. A patch replaces a step whole, its `next` included, so a step
 * that differs in anything is the tenant's (TUI04S01c).
 */
const partsLeftAlone = (body: LiveWorkflow['body'], staffs: LiveWorkflow['body']): Set<string> => {
  const theirs = new Map(staffs.steps.map((step) => [step.id, step]));
  const parts = new Set<string>();
  if (isDeepStrictEqual(body.trigger, staffs.trigger)) parts.add(TRIGGER_PART);
  for (const step of body.steps) {
    if (isDeepStrictEqual(step, theirs.get(step.id))) parts.add(step.id);
  }
  return parts;
};

/**
 * Where a body names the person who saved the record of its record trigger, as its run resolves
 * the names (`rolePersonReads`): with the role it runs as from `roles`, none for a run as the
 * triggering user.
 */
const personReads = (
  body: LiveWorkflow['body'],
  schema: ReturnType<typeof toSchemaView>,
  roles: ReadonlyMap<string, LiveRole>,
): WorkflowRead[] => {
  const role = body.runAs?.kind === 'role' ? roles.get(body.runAs.roleId) : undefined;
  return rolePersonReads(schema, body, role === undefined ? undefined : roleDefOf(role, schema));
};

/**
 * The issues of a template upgrade or an `upgrades.rollback` that makes `after` live in place of
 * the published `before` (T08ES18b). Each live, enabled workflow of `after` that the tenant
 * document of `after` holds (it or its service role, as publish decides) and that the write makes
 * new or changes (its body, or its service role's grants or rules) is judged against what it ran
 * as in `before`:
 * - run as a role R: the holder is the role the workflow ran as in `before`, as it was there (R
 *   when the workflow is new, or when it was switched off and the tenant document has no entry of
 *   it: staff's body, on a role the tenant holds; nobody when that role was not live there, the
 *   workflow ran as the triggering user, or it was switched off with a body the tenant holds,
 *   which nobody judged: TUI04S01c);
 *   `run_as_exceeds` when R in `after` is not covered by it (`coverIssues`, then
 *   `conditionIssues`) or, in the same message, for each place that names the person who saved the
 *   record of a record trigger (TUI04S01: `rolePersonReads`; a role's run may start for records the
 *   role cannot read), when neither the body in `before`, if it was enabled, nor the template's own
 *   version names that person, the latter at a part the tenant left alone (`partsLeftAlone`),
 *   `missing_ref` for a name hidden from it, `invalid_formula` for a formula
 *   naming what it cannot see; what the template's own version of the workflow gives against the
 *   same holder is staff's work and is removed from the last two, never from the first;
 * - run as the triggering user: no holder is fixed, so `run_as_exceeds` for each write (a create or
 *   update of a record type, a field of its `values`) and for each read (`workflowReads` but the
 *   trigger fields: a field a formula or placeholder reads, the id a notify or approval step hands
 *   on; T08E merge-check D1), and `missing_ref` for each trigger name, that neither its body in
 *   `before` nor the template's own version has. The body in `before` counts against the schema of
 *   `before`, by record type and field, only when it was enabled and ran as the triggering user
 *   there too: a role's run reaches only the records the role reads (TUI04S01b), and what was
 *   switched off nobody judged. The template's own version counts against the template's schema only
 *   when it runs as the triggering user itself, and only for the same step (or the trigger) where
 *   the tenant left that alone: a step the tenant changed is judged as his (TUI04S01c).
 * Workflows in the order of `effectiveConfig(after)`, per workflow `run_as_exceeds`, `missing_ref`,
 * `invalid_formula`; then `too_many_active` when more workflows of `after` are live and enabled
 * (templates included) than `activeLimit`.
 */
export function workflowUpgradeIssues(input: WorkflowUpgradeInput): ConfigIssue[] {
  const { before, after, activeLimit } = input;
  const next = effectiveConfig(after);
  const prev = effectiveConfig(before);
  const enabled = next.objects.filter(
    (o): o is LiveWorkflow => o.kind === 'workflow' && o.body.enabled === true,
  );
  const own = entryIds(after.doc);
  const prevWorkflows = byId(prev, 'workflow');
  const prevRoles = byId(prev, 'role');
  const nextRoles = byId(next, 'role');
  const schema = toSchemaView(next);
  let prevSchema: ReturnType<typeof toSchemaView> | undefined;
  const prevSchemaOf = () => {
    prevSchema ??= toSchemaView(prev);
    return prevSchema;
  };
  /** The template layers of `after` alone, with an empty tenant document: staff's work. */
  let template:
    | {
        workflows: Map<string, LiveWorkflow>;
        roles: Map<string, LiveRole>;
        schema: ReturnType<typeof toSchemaView>;
      }
    | undefined;
  const templateOf = () => {
    if (template === undefined) {
      const staffs = effectiveConfig({
        layers: after.layers,
        doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
      });
      template = {
        workflows: byId(staffs, 'workflow'),
        roles: byId(staffs, 'role'),
        schema: toSchemaView(staffs),
      };
    }
    return template;
  };
  const issues: ConfigIssue[] = [];

  for (const w of enabled) {
    const runAs = w.body.runAs;
    const roleId = runAs?.kind === 'role' ? runAs.roleId : undefined;
    // Staff's work alone: the template grants it.
    if (!own.has(w.id) && (roleId === undefined || !own.has(roleId))) continue;
    const was = prevWorkflows.get(w.id);
    const role = roleId === undefined ? undefined : nextRoles.get(roleId);
    const changed =
      was === undefined ||
      !isDeepStrictEqual(was.body, w.body) ||
      (roleId !== undefined &&
        roleDiffers(prev, next, roleId, { before: prevSchemaOf, after: () => schema }));
    if (!changed) continue;
    const path = `objects.${w.id}`;
    const staffs = templateOf().workflows.get(w.id);
    // The body before, when somebody judged it: nobody judges a workflow that is switched off.
    const judged = was?.body.enabled === true ? was.body : undefined;
    const alone = staffs === undefined ? new Set<string>() : partsLeftAlone(w.body, staffs.body);

    if (roleId !== undefined) {
      // What the workflow ran as before: the role it ran as then, as it was (a template that moves
      // a tenant-held workflow to another role must not widen it either); nobody when it ran as
      // the triggering user, who is no fixed holder, or was switched off; R as it was when the
      // workflow is new, or staff switch on one of theirs that the tenant never patched.
      const wasRunAs = judged?.runAs;
      const holder =
        was === undefined || (judged === undefined && !own.has(w.id))
          ? holderOf(prevRoles.get(roleId), prevSchemaOf)
          : wasRunAs?.kind === 'role'
            ? holderOf(prevRoles.get(wasRunAs.roleId), prevSchemaOf)
            : NOBODY;
      const exceeds: (CoverIssue | TriggerReadIssue)[] = [];
      if (role !== undefined) {
        const def = roleDefOf(role, schema);
        exceeds.push(...coverIssues(holder, def), ...conditionIssues(holder, def));
      }
      // Who saved the record (TUI04S01): no role covers it, so it is judged as a read of a run as
      // the triggering user is, against what the workflow named before and what staff's version of
      // it names where the tenant left that alone.
      const coveredPerson = new Set(
        judged === undefined ? [] : personReads(judged, prevSchemaOf(), prevRoles).map(readKey),
      );
      const staffPerson = new Set(
        staffs === undefined
          ? []
          : personReads(staffs.body, templateOf().schema, templateOf().roles).map(partReadKey),
      );
      for (const read of personReads(w.body, schema, nextRoles)) {
        if (coveredPerson.has(readKey(read))) continue;
        if (alone.has(partOf(read.path)) && staffPerson.has(partReadKey(read))) continue;
        exceeds.push({ path: read.path, typeId: read.typeId, field: read.fieldId });
      }
      if (exceeds.length > 0) {
        issues.push({ path, code: 'run_as_exceeds', message: JSON.stringify(exceeds) });
      }
      const staffNames = new Set(
        staffs === undefined ? [] : hiddenNames(holder, staffs.body).map(nameKey),
      );
      const names = hiddenNames(holder, w.body).filter((n) => !staffNames.has(nameKey(n)));
      if (names.length > 0) {
        issues.push({
          path,
          code: 'missing_ref',
          message: JSON.stringify(names.map((n) => n.path)),
        });
      }
      const hidden = hiddenFor(holder);
      const staffFormulas = new Set(
        staffs === undefined
          ? []
          : workflowFormulaIssues(templateOf().schema, staffs.body, { hidden }).map(formulaKey),
      );
      const found = workflowFormulaIssues(schema, w.body, { hidden }).filter(
        (i) => !staffFormulas.has(formulaKey(i)),
      );
      if (found.length > 0) {
        issues.push({
          path,
          code: 'invalid_formula',
          message: JSON.stringify(found.map((i) => ({ path: i.path, code: i.code }))),
        });
      }
      continue;
    }

    if (runAs?.kind === 'trigger') {
      // What it did as a role is no cover (TUI04S01b): such a run reads and changes only the
      // records the role reads, this one every record the triggering user reads. The same holds for
      // staff's version of it, which speaks only for the parts the tenant left alone (TUI04S01c).
      const wasBody = judged?.runAs?.kind === 'trigger' ? judged : undefined;
      const staffBody = staffs?.body.runAs?.kind === 'trigger' ? staffs.body : undefined;
      const coveredWrites = new Set(
        wasBody === undefined ? [] : workflowWrites(wasBody).map(writeKey),
      );
      const staffWrites = new Set(
        staffBody === undefined
          ? []
          : workflowWrites(staffBody).map((x) => inPart(x.step, writeKey(x) ?? '')),
      );
      const exceeds: (TriggerWriteIssue | TriggerReadIssue)[] = [];
      for (const write of workflowWrites(w.body)) {
        const key = writeKey(write);
        if (key !== null && coveredWrites.has(key)) continue;
        if (key !== null && alone.has(write.step) && staffWrites.has(inPart(write.step, key))) {
          continue;
        }
        exceeds.push(
          'action' in write
            ? { step: write.step, action: write.action }
            : { step: write.step, field: write.field },
        );
      }
      // What it reads, as a run as a wider user reads it: nothing new either (D1). Its trigger
      // fields are the trigger names judged below (`missing_ref`).
      const readsOf = (s: ReturnType<typeof toSchemaView>, body: unknown): WorkflowRead[] =>
        workflowReads(s, body).filter((r) => !r.path.startsWith('trigger.fields.'));
      const coveredReads = new Set(
        wasBody === undefined ? [] : readsOf(prevSchemaOf(), wasBody).map(readKey),
      );
      const staffReads = new Set(
        staffBody === undefined ? [] : readsOf(templateOf().schema, staffBody).map(partReadKey),
      );
      const seenReads = new Set<string>();
      for (const read of readsOf(schema, w.body)) {
        const key = readKey(read);
        if (coveredReads.has(key) || seenReads.has(key)) continue;
        if (alone.has(partOf(read.path)) && staffReads.has(partReadKey(read))) continue;
        seenReads.add(key);
        exceeds.push({ path: read.path, typeId: read.typeId, field: read.fieldId });
      }
      if (exceeds.length > 0) {
        issues.push({ path, code: 'run_as_exceeds', message: JSON.stringify(exceeds) });
      }
      const known = [wasBody, alone.has(TRIGGER_PART) ? staffBody : undefined];
      const coveredNames = new Set(
        known.flatMap((b) =>
          b === undefined ? [] : workflowNames(b, { triggerOnly: true }).map(nameKey),
        ),
      );
      const names = workflowNames(w.body, { triggerOnly: true }).filter(
        (n) => !coveredNames.has(nameKey(n)),
      );
      if (names.length > 0) {
        issues.push({
          path,
          code: 'missing_ref',
          message: JSON.stringify(names.map((n) => n.path)),
        });
      }
    }
  }

  if (enabled.length > activeLimit) {
    issues.push({ path: 'objects', code: 'too_many_active', message: WORKFLOWS_ACTIVE_KEY });
  }
  return issues;
}
