// The workflow checks of a template upgrade and of `upgrades.rollback` (T08ES18b, closing T08C's
// open point 3 and finding F-21; design part 8, 2.25 as the owner changed it on 11 December 2026;
// configuration.md §7.15, §10.7). An upgrade has no author, so what each workflow is judged against
// is what it ran as before the write: a workflow the tenant holds (it or its service role) and that
// the write makes new or changes may run as no more than it did. Staff's work alone (a template
// workflow on a template role the tenant has no entry for) is allowed, and so is what the
// template's own version of a workflow gives, except a widened role; that version speaks only for
// a workflow the tenant left to do what the template has it do (the same trigger, first step and
// steps: one changed step makes the whole workflow the tenant's, because a step works on what the
// others hand it), and for a run as the triggering user only when it runs as that user too. A body
// that was switched off covers nothing, because publishing never judged it (TUI04S01c and its
// review). What a workflow reads and names also depends on the schema, so a write that changes only
// the schema is judged too (TUI04S01d, `schemaGives`): an unchanged workflow the tenant holds for
// what the new schema gives it and the old one did not, and a workflow of staff's alone for what the
// tenant's own part of the schema gives it; and one the write changes as well, run as the triggering
// user, for what a computed, numbered or default-fed field it goes on reading newly shows (the
// review of TUI04S01d). `roleConditionNotices` (TUI04S01e) stands beside the refusals and refuses nothing: it
// says where a role's own condition starts to pick records by a value the role cannot see, for each
// workflow that runs as the role and each API key and outgoing webhook that acts as it (TUI04S01f).
// Built on the publish check's helpers (`publish-check.ts`). Pure: no I/O; the stacks are not
// changed. `installLayers` (../industry/install.ts) asks it too, so it stands here and
// `@erp/server-admin` exports it again.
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
import {
  buildAccessPolicy,
  type CoverIssue,
  coverIssues,
  grantsOf,
  RULE_ACTIONS,
  type RuleAction,
} from '@erp/permissions';
import { parseExpr } from '@erp/records/expr';
import { plansOf } from '@erp/records/formula/server';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type SchemaView,
} from '@erp/records/model';
import type { ActingAsRole } from '../api-keys/acting.ts';
import {
  conditionFields,
  conditionIssues,
  entryIds,
  fieldsOf as exprFieldsOf,
  hiddenFor,
  hiddenNames,
  type PublishHolder,
  readsEveryRecord,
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
} from './publish-check.ts';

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
const holderOf = (role: LiveRole | undefined, schema: () => SchemaView): PublishHolder => {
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

/**
 * Whether `body` does exactly what `staffs`, the template's own version of it, does: the same
 * trigger, the same first step and the same steps, in the same order. Its name, its description
 * and whether it is on are no part of that; what it runs as is judged on its own. Only then does
 * the template's version speak for the workflow. A step the tenant left alone is no staff's work
 * in a workflow the tenant changed elsewhere: it sends what a changed step saved, takes its address
 * from one, or runs because a changed condition let it (TUI04S01c review).
 */
const sameWork = (body: LiveWorkflow['body'], staffs: LiveWorkflow['body']): boolean =>
  isDeepStrictEqual(body.trigger, staffs.trigger) &&
  isDeepStrictEqual(body.start, staffs.start) &&
  isDeepStrictEqual(body.steps, staffs.steps);

/**
 * Where a body names the person who saved the record of its record trigger, as its run resolves
 * the names (`rolePersonReads`): with the role it runs as from `roles`, none for a run as the
 * triggering user.
 */
const personReads = (
  body: LiveWorkflow['body'],
  schema: SchemaView,
  roles: ReadonlyMap<string, LiveRole>,
): WorkflowRead[] => {
  const role = body.runAs?.kind === 'role' ? roles.get(body.runAs.roleId) : undefined;
  return rolePersonReads(schema, body, role === undefined ? undefined : roleDefOf(role, schema));
};

/** A field of a record type; `fieldId` may be a system name. */
type FieldAt = Pick<WorkflowRead, 'typeId' | 'fieldId'>;

/**
 * What the value of a field shows of other fields, at any depth, in `schema`: what the formula of
 * a computed field reads (its own fields, those it reaches through references, the records and
 * the condition of a rollup), the fields a number pattern is dated by or counted per, and what the
 * formula of a default reads (the inputs `effectivePolicy` hides such a field with; here with
 * their record types, and system names too). A formula that does not plan shows nothing: the
 * stack's own issues refuse it.
 */
function shownBy(schema: SchemaView): (field: FieldAt) => FieldAt[] {
  const plans = plansOf(schema);
  const defs = new Map(
    schema.types.flatMap((t) => t.fields.map((f) => [f.id, { typeId: t.id, def: f }] as const)),
  );
  const inputsOf = ({ typeId, fieldId }: FieldAt): FieldAt[] => {
    const own = (id: string): FieldAt => ({ typeId, fieldId: id });
    const auto = defs.get(fieldId)?.def.autoNumber;
    const inputs = [auto?.dateFieldId, auto?.perFieldId].flatMap((id) =>
      id === undefined ? [] : [own(id)],
    );
    const plan = plans.types.get(typeId)?.computed.get(fieldId)?.plan;
    inputs.push(...(plan?.deps ?? []).map(own));
    inputs.push(...(plans.types.get(typeId)?.defaults.get(fieldId)?.deps ?? []).map(own));
    for (const need of plan?.needs ?? []) {
      if (need.k === 'rollup') {
        const ids = [need.fieldId, ...(need.measure === undefined ? [] : [need.measure])];
        if (need.where !== undefined) ids.push(...exprFieldsOf(parseExpr(need.where)));
        inputs.push(...ids.map((id) => ({ typeId: need.typeId, fieldId: id })));
        continue;
      }
      // Each reference walked, on the type it stands on, then the fields of the type it leads to.
      let at = typeId;
      for (const ref of need.path) {
        inputs.push({ typeId: at, fieldId: ref });
        at = defs.get(ref)?.def.targetTypeId ?? at;
      }
      inputs.push(...need.fields.map((id) => ({ typeId: at, fieldId: id })));
    }
    return inputs;
  };
  return (field) => {
    const found = new Map<string, FieldAt>();
    const open = [field];
    for (let next = open.pop(); next !== undefined; next = open.pop()) {
      for (const input of inputsOf(next)) {
        const key = JSON.stringify([input.typeId, input.fieldId]);
        if (found.has(key)) continue;
        found.set(key, input);
        open.push(input);
      }
    }
    return [...found.values()];
  };
}

/** A body in one schema, with the roles live beside it. */
interface Side {
  body: LiveWorkflow['body'];
  schema: SchemaView;
  roles: ReadonlyMap<string, LiveRole>;
}

/** The policy as the record store applies it on `schema`: hidden is inherited by computed fields. */
const seenIn = (holder: PublishHolder, schema: SchemaView): PublishHolder => ({
  ...holder,
  policy: effectivePolicy(holder.policy, schema),
});

const readRuleOf = ({ types, all }: AccessPolicy, typeId: string): AccessRule | undefined =>
  (Object.hasOwn(types, typeId) ? types[typeId] : all)?.read;

/** What a run as the triggering user reads on a side, what the fields it reads show included. */
const readsAsTrigger = ({ schema, body }: Side): WorkflowRead[] => {
  const shown = shownBy(schema);
  return workflowReads(schema, body).flatMap((read) => [
    read,
    ...shown(read).map((field) => ({ path: read.path, ...field })),
  ]);
};

/** The role a side's body runs as, as a holder whose policy is the one the store applies there. */
const runRoleOf = ({ body, schema, roles }: Side): PublishHolder =>
  seenIn(
    holderOf(body.runAs?.kind === 'role' ? roles.get(body.runAs.roleId) : undefined, () => schema),
    schema,
  );

/** What a side's body reads there: run as a role, only what that role sees. */
const readsOn = (side: Side): WorkflowRead[] => {
  if (side.body.runAs?.kind === 'trigger') return readsAsTrigger(side);
  const hidden = hiddenFor(runRoleOf(side));
  return workflowReads(side.schema, side.body).filter((r) => !hidden(r.typeId, r.fieldId));
};

/** Those of `reads` that none of `known` is, each record type and field once, in order. */
function unseen(reads: readonly WorkflowRead[], known: readonly WorkflowRead[]): WorkflowRead[] {
  const seen = new Set(known.map(readKey));
  return reads.filter((read) => {
    const key = readKey(read);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Whether two bodies have the same trigger or step where the body path `path` points. */
function samePart(a: LiveWorkflow['body'], b: LiveWorkflow['body'], path: string): boolean {
  const stepId = /^steps\.([^.]+)/.exec(path)?.[1];
  if (stepId === undefined) return isDeepStrictEqual(a.trigger, b.trigger);
  const stepOf = (body: LiveWorkflow['body']) => body.steps.find((s) => s.id === stepId);
  return isDeepStrictEqual(stepOf(a), stepOf(b));
}

/** What a schema gives a workflow: reads, hidden names and formula issues, as publishing has them. */
interface SchemaGives {
  reads: WorkflowRead[];
  names: WorkflowName[];
  formulas: { path: string; code: string }[];
}

/**
 * What the schema of `now` gives its workflow that none of `known` has (TUI04S01d), as publishing
 * judges an unchanged workflow under a changed schema:
 * - run as the triggering user, nobody is fixed, so every read counts, by record type and field,
 *   and with it what a computed, numbered or default-fed field it reads shows. A known side counts
 *   only when it runs as the triggering user itself. What it writes and the names of its trigger are ids of the
 *   body, the same in every schema;
 * - run as a role, against `holder`, the role as it was before the write: who saved the record
 *   where the workflow names them (no role covers it, as for a changed workflow); a name or a
 *   formula hidden from the holder, a computed field that reads what is hidden from it included;
 *   and, where staff gave the role more in the same write, a read the role now has and the holder
 *   had not on the same records.
 */
function schemaGives(now: Side, known: readonly Side[], holder: PublishHolder): SchemaGives {
  if (now.body.runAs?.kind === 'trigger') {
    const same = known.filter((side) => side.body.runAs?.kind === 'trigger');
    return { reads: unseen(readsOn(now), same.flatMap(readsOn)), names: [], formulas: [] };
  }
  const namesOn = (side: Side) => hiddenNames(seenIn(holder, side.schema), side.body);
  const knownNames = new Set(known.flatMap(namesOn).map(nameKey));
  const names = namesOn(now).filter((n) => !knownNames.has(nameKey(n)));
  const formulasOn = (side: Side) =>
    workflowFormulaIssues(side.schema, side.body, {
      hidden: hiddenFor(seenIn(holder, side.schema)),
    });
  // An issue is known by its place, so only where that place holds the same text.
  const knownFormulas = new Set(
    known.flatMap((side) =>
      formulasOn(side)
        .filter((i) => samePart(side.body, now.body, i.path))
        .map(formulaKey),
    ),
  );
  const formulas = formulasOn(now).filter((i) => !knownFormulas.has(formulaKey(i)));

  const personOn = (side: Side) => personReads(side.body, side.schema, side.roles);
  const person = unseen(personOn(now), known.flatMap(personOn));
  const refused = new Set([...names, ...formulas].map((i) => i.path));
  const was = seenIn(holder, now.schema);
  const hidden = hiddenFor(was);
  const everyRecord = readsEveryRecord(was);
  const role = runRoleOf(now);
  const covered = ({ typeId, fieldId }: WorkflowRead): boolean =>
    everyRecord(typeId, fieldId) ||
    (!hidden(typeId, fieldId) &&
      isDeepStrictEqual(readRuleOf(was.policy, typeId), readRuleOf(role.policy, typeId)));
  const reads = unseen(readsOn(now), [...person, ...known.flatMap(readsOn)]).filter(
    (r) => !covered(r) && !refused.has(r.path),
  );
  return { reads: [...person, ...reads], names, formulas };
}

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
 *   version names that person, `missing_ref` for a name hidden from it, `invalid_formula` for a
 *   formula naming what it cannot see; what the template's own version of the workflow gives
 *   against the same holder is staff's work and is removed from the last two, and never from the
 *   cover of the role;
 * - run as the triggering user: no holder is fixed, so `run_as_exceeds` for each write (a create or
 *   update of a record type, a field of its `values`) and for each read (`workflowReads` but the
 *   trigger fields: a field a formula or placeholder reads, the id a notify or approval step hands
 *   on; T08E merge-check D1), and `missing_ref` for each trigger name, that neither its body in
 *   `before` nor the template's own version has. The body in `before` counts against the schema of
 *   `before`, by record type and field, only when it was enabled and ran as the triggering user
 *   there too: a role's run reaches only the records the role reads (TUI04S01b), and what was
 *   switched off nobody judged. The template's own version counts against the template's schema only
 *   when it runs as the triggering user itself.
 * In both kinds of run the template's own version counts only when the workflow does what that
 * version does (`sameWork`: the tenant left the trigger, the first step and every step as the
 * template has them). A workflow the tenant changed in any of these is judged whole as the tenant's,
 * the steps he left alone included (TUI04S01c review).
 * TUI04S01d: a live, enabled workflow the write leaves as it was is judged for what the schema gives
 * it (`schemaGives`, the same codes), and so is staff's work:
 * - one the tenant document holds (it or its service role), when the schemas of `before` and `after`
 *   differ: for what it has in the schema of `after` and had not in that of `before`. The template's
 *   own version does not count here, as it does not when a tenant publishes;
 * - one the tenant document has no entry of, neither it nor its service role, new, changed or
 *   unchanged, when the tenant's own part changes the schema: for what it has in the whole schema of
 *   `after` and neither in that of the template layers alone nor, when it was enabled, before the
 *   write. Whatever else staff changed is staff's work.
 * The review of TUI04S01d: a workflow the tenant document holds that the write changes as well is
 * judged as above and, run as the triggering user, also for what the fields it goes on reading show
 * in the schema of `after` (`shownBy`: a computed field, a number pattern, a default formula; the trigger
 * fields whose names stay included): `run_as_exceeds` for each field of a record type so shown that neither its
 * body before, in the schema of `before`, nor the template's own version, in the template's schema,
 * each only where it counts above, reads or shows. A field it newly reads is refused once, as
 * above, without what it shows. Run as a role nothing is added: such a run reads as its role, which
 * `coverIssues` keeps within the role before, and a computed field is hidden from it with what it
 * reads. Only the conditions of the role read what it cannot see, so `conditionIssues` judges them
 * on the rights of the role before as the store applies them on the schema of `after`.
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
  let prevSchema: SchemaView | undefined;
  const prevSchemaOf = () => {
    prevSchema ??= toSchemaView(prev);
    return prevSchema;
  };
  /** The template layers of `after` alone, with an empty tenant document: staff's work. */
  let template:
    | {
        workflows: Map<string, LiveWorkflow>;
        roles: Map<string, LiveRole>;
        schema: SchemaView;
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
  let schemaMoved: boolean | undefined;
  /** Whether the write changes the schema. */
  const schemaChanged = () => {
    schemaMoved ??= !isDeepStrictEqual(prevSchemaOf(), schema);
    return schemaMoved;
  };
  let tenantPart: boolean | undefined;
  /** Whether the tenant's own part of the configuration changes the schema of the template. */
  const tenantShapesSchema = () => {
    tenantPart ??= !isDeepStrictEqual(templateOf().schema, schema);
    return tenantPart;
  };
  const issues: ConfigIssue[] = [];
  const reportGiven = (path: string, { reads, names, formulas }: SchemaGives): void => {
    const add = (code: ConfigIssue['code'], found: unknown[]): void => {
      if (found.length > 0) issues.push({ path, code, message: JSON.stringify(found) });
    };
    const exceeds: TriggerReadIssue[] = reads.map((r) => ({
      path: r.path,
      typeId: r.typeId,
      field: r.fieldId,
    }));
    add('run_as_exceeds', exceeds);
    add(
      'missing_ref',
      names.map((n) => n.path),
    );
    add(
      'invalid_formula',
      formulas.map((i) => ({ path: i.path, code: i.code })),
    );
  };

  for (const w of enabled) {
    const runAs = w.body.runAs;
    const roleId = runAs?.kind === 'role' ? runAs.roleId : undefined;
    const was = prevWorkflows.get(w.id);
    const path = `objects.${w.id}`;
    // The body before, when somebody judged it: nobody judges a workflow that is switched off.
    const judged = was?.body.enabled === true ? was.body : undefined;
    // What a role's run is judged against: the role it ran as before, as it was (a template that
    // moves a tenant-held workflow to another role must not widen it either); nobody when it ran as
    // the triggering user, who is no fixed holder, or was switched off; R as it was when the
    // workflow is new, or staff switch on one of theirs that the tenant never patched.
    const holderBefore = (): PublishHolder => {
      const wasRunAs = judged?.runAs;
      if (was === undefined || (judged === undefined && !own.has(w.id))) {
        return holderOf(roleId === undefined ? undefined : prevRoles.get(roleId), prevSchemaOf);
      }
      return wasRunAs?.kind === 'role'
        ? holderOf(prevRoles.get(wasRunAs.roleId), prevSchemaOf)
        : NOBODY;
    };
    const now: Side = { body: w.body, schema, roles: nextRoles };
    const beforeSide = (): Side[] =>
      judged === undefined ? [] : [{ body: judged, schema: prevSchemaOf(), roles: prevRoles }];
    // Staff's work alone: the template grants it, but not what the tenant's part of the schema
    // makes of it.
    if (!own.has(w.id) && (roleId === undefined || !own.has(roleId))) {
      if (tenantShapesSchema()) {
        const { schema: staffSchema, roles } = templateOf();
        const alone: Side = { body: w.body, schema: staffSchema, roles };
        reportGiven(path, schemaGives(now, [alone, ...beforeSide()], holderBefore()));
      }
      continue;
    }
    const role = roleId === undefined ? undefined : nextRoles.get(roleId);
    const changed =
      was === undefined ||
      !isDeepStrictEqual(was.body, w.body) ||
      (roleId !== undefined &&
        roleDiffers(prev, next, roleId, { before: prevSchemaOf, after: () => schema }));
    if (!changed) {
      if (schemaChanged()) reportGiven(path, schemaGives(now, beforeSide(), holderBefore()));
      continue;
    }
    // The template's own version speaks for the workflow only when the tenant left what it does
    // as the template has it; one the tenant changed is judged whole as his.
    const ofTemplate = templateOf().workflows.get(w.id);
    const staffs =
      ofTemplate !== undefined && sameWork(w.body, ofTemplate.body) ? ofTemplate : undefined;

    if (roleId !== undefined) {
      const holder = holderBefore();
      const exceeds: (CoverIssue | TriggerReadIssue)[] = [];
      if (role !== undefined) {
        const def = roleDefOf(role, schema);
        // The conditions as publishing judges them (`serviceRoleIssues`): on the policy as the store
        // applies it, because a condition reads fields the role cannot see, so one on a
        // computed, numbered or default-fed field over what is hidden from the holder picks the
        // records by the hidden value.
        exceeds.push(...coverIssues(holder, def), ...conditionIssues(seenIn(holder, schema), def));
      }
      // Who saved the record (TUI04S01): no role covers it, so it is judged as a read of a run as
      // the triggering user is, against what the workflow named before and what staff's version of
      // it names.
      const coveredPerson = new Set(
        judged === undefined ? [] : personReads(judged, prevSchemaOf(), prevRoles).map(readKey),
      );
      const staffPerson = new Set(
        staffs === undefined
          ? []
          : personReads(staffs.body, templateOf().schema, templateOf().roles).map(readKey),
      );
      for (const read of personReads(w.body, schema, nextRoles)) {
        if (coveredPerson.has(readKey(read)) || staffPerson.has(readKey(read))) continue;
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
      // staff's version of it (TUI04S01c).
      const wasBody = judged?.runAs?.kind === 'trigger' ? judged : undefined;
      const staffBody = staffs?.body.runAs?.kind === 'trigger' ? staffs.body : undefined;
      const known = [wasBody, staffBody];
      const coveredWrites = new Set(
        known.flatMap((b) => (b === undefined ? [] : workflowWrites(b).map(writeKey))),
      );
      const exceeds: (TriggerWriteIssue | TriggerReadIssue)[] = [];
      for (const write of workflowWrites(w.body)) {
        const key = writeKey(write);
        if (key !== null && coveredWrites.has(key)) continue;
        exceeds.push(
          'action' in write
            ? { step: write.step, action: write.action }
            : { step: write.step, field: write.field },
        );
      }
      // What it reads, as a run as a wider user reads it: nothing new either (D1). Its trigger
      // fields are the trigger names judged below (`missing_ref`).
      const readsOf = (s: SchemaView, body: unknown): WorkflowRead[] =>
        workflowReads(s, body).filter((r) => !r.path.startsWith('trigger.fields.'));
      const coveredReads = new Set(
        wasBody === undefined ? [] : readsOf(prevSchemaOf(), wasBody).map(readKey),
      );
      const staffReads = new Set(
        staffBody === undefined ? [] : readsOf(templateOf().schema, staffBody).map(readKey),
      );
      const seenReads = new Set<string>();
      // The reads that stay: what the workflow read before, or staff's version reads.
      const kept: WorkflowRead[] = [];
      for (const read of readsOf(schema, w.body)) {
        const key = readKey(read);
        if (coveredReads.has(key) || staffReads.has(key)) {
          kept.push(read);
          continue;
        }
        if (seenReads.has(key)) continue;
        seenReads.add(key);
        exceeds.push({ path: read.path, typeId: read.typeId, field: read.fieldId });
      }
      const coveredNames = new Set(
        known.flatMap((b) =>
          b === undefined ? [] : workflowNames(b, { triggerOnly: true }).map(nameKey),
        ),
      );
      const names = workflowNames(w.body, { triggerOnly: true }).filter(
        (n) => !coveredNames.has(nameKey(n)),
      );
      // A field that stays is known by its id, not by what it shows: a computed, numbered or
      // default-fed field may read more in the schema of `after` than where it was judged (TUI04S01d review), as for
      // an unchanged workflow (`schemaGives`). So what the fields that stay show (the trigger
      // fields whose names stay with them) and no known side reads or shows is new. A field that
      // is new itself is refused above or below as such, once, without what it shows.
      const newNames = new Set(names.map((n) => n.path));
      const watched = workflowReads(schema, w.body).filter(
        (r) => r.path.startsWith('trigger.fields.') && !newNames.has(r.path),
      );
      const staying = [...watched, ...kept];
      if (staying.length > 0) {
        const sides: Side[] = [];
        if (wasBody !== undefined) {
          sides.push({ body: wasBody, schema: prevSchemaOf(), roles: prevRoles });
        }
        if (staffBody !== undefined) {
          sides.push({ body: staffBody, schema: templateOf().schema, roles: templateOf().roles });
        }
        const shownBefore = new Set(sides.flatMap(readsOn).map(readKey));
        const shown = shownBy(schema);
        for (const read of staying) {
          for (const { typeId, fieldId } of shown(read)) {
            const key = readKey({ path: read.path, typeId, fieldId });
            if (shownBefore.has(key) || seenReads.has(key)) continue;
            seenReads.add(key);
            exceeds.push({ path: read.path, typeId, field: fieldId });
          }
        }
      }
      if (exceeds.length > 0) {
        issues.push({ path, code: 'run_as_exceeds', message: JSON.stringify(exceeds) });
      }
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

/** The code of a `RoleConditionNotice`. */
export const ROLE_CONDITION_HIDDEN = 'role_condition_hidden';

/**
 * TUI04S01e: after the write, a role picks its records by a value it cannot see itself: its own
 * condition for `action` on `typeId` names `fieldId`, which is hidden from it. Ids only, of the
 * configuration: no value and no name.
 */
export interface RoleConditionFound {
  code: typeof ROLE_CONDITION_HIDDEN;
  roleId: string;
  typeId: string;
  action: RuleAction;
  /** The field the condition names. */
  fieldId: string;
  /** The hidden fields it reaches, at any depth: `fieldId` itself, or what its formula reads. */
  reaches: { typeId: string; fieldId: string }[];
}

/**
 * Such a condition and one thing that acts as its role: a workflow (`workflowId`), or an API key or
 * an outgoing webhook (`acting`, TUI04S01f): which of the two, its id and the name a member gave
 * it, and nothing else of it. A rollout keeps no name (`storedNotices`).
 */
export type RoleConditionNotice = RoleConditionFound &
  (
    | { workflowId: string; acting?: never }
    | {
        workflowId?: never;
        acting: Pick<ActingAsRole, 'kind' | 'id'> & Partial<Pick<ActingAsRole, 'name'>>;
      }
  );

type ConditionAt = Pick<RoleConditionNotice, 'typeId' | 'action' | 'fieldId'>;
const conditionKey = (c: ConditionAt): string => JSON.stringify([c.typeId, c.action, c.fieldId]);

/**
 * Where the conditions of `role` (its `when`, its branches and theirs, for each of the four
 * actions) name a field that is hidden from the role itself as the store applies its policy on
 * `schema`, the schema of the stack the role is live in; by type, action and field.
 */
function hiddenConditions(role: LiveRole, schema: SchemaView): ConditionAt[] {
  const holder = holderOf(role, () => schema);
  let seen: ReturnType<typeof hiddenFor> | undefined;
  // Every role of the stack is asked, and most have no condition: the policy is built when one has.
  const hidden = (typeId: string, fieldId: string): boolean => {
    seen ??= hiddenFor(seenIn(holder, schema));
    return seen(typeId, fieldId);
  };
  const found: ConditionAt[] = [];
  for (const [typeId, entry] of Object.entries(holder.policy.types)) {
    for (const action of RULE_ACTIONS) {
      const rule = entry[action];
      // A condition `parseExpr` refuses allows nothing: `buildAccessPolicy` made it so already.
      if (!rule.allow || rule.when === undefined) continue;
      for (const fieldId of conditionFields(rule.when, rule.via)) {
        if (hidden(typeId, fieldId)) found.push({ typeId, action, fieldId });
      }
    }
  }
  return found;
}

/** The conditions `workflowUpgradeIssues` refuses a workflow for (`conditionIssues`), by its path. */
function refusedConditions(issues: readonly ConfigIssue[], path: string): Set<string> {
  const refused = new Set<string>();
  for (const issue of issues) {
    if (issue.path !== path || issue.code !== 'run_as_exceeds') continue;
    for (const found of JSON.parse(issue.message ?? '[]') as Partial<CoverIssue>[]) {
      const { kind, typeId, action, fieldId } = found;
      if (kind !== 'hidden' || !typeId || !action || !fieldId) continue;
      refused.add(conditionKey({ typeId, action, fieldId }));
    }
  }
  return refused;
}

/**
 * The roles of `after` whose own condition names a field hidden from that same role in the schema of
 * `after`, and did not before: the role as it was, in the schema of `before`, had no condition for
 * that action on that field, or saw the field. So whatever acts as the role starts to pick its
 * records by a value the role cannot see, because a computed, numbered or default-fed field came
 * to read it or the role got the condition. By role id, only roles with some; by type, action and field.
 */
export function changedRoleConditions({
  before,
  after,
}: Pick<WorkflowUpgradeInput, 'before' | 'after'>): Map<string, RoleConditionFound[]> {
  const next = effectiveConfig(after);
  const schema = toSchemaView(next);
  const shown = shownBy(schema);
  let was: { roles: Map<string, LiveRole>; schema: SchemaView } | undefined;
  const old = () => {
    if (was === undefined) {
      const prev = effectiveConfig(before);
      was = { roles: byId(prev, 'role'), schema: toSchemaView(prev) };
    }
    return was;
  };
  const reachesOf = (role: LiveRole, { typeId, fieldId }: ConditionAt): FieldAt[] => {
    // On the policy as built: what the role hides itself, not the computed fields over it.
    const hidden = hiddenFor(holderOf(role, () => schema));
    return [{ typeId, fieldId }, ...shown({ typeId, fieldId })]
      .filter((f) => hidden(f.typeId, f.fieldId))
      .map((f) => ({ typeId: f.typeId, fieldId: f.fieldId }));
  };
  const changed = new Map<string, RoleConditionFound[]>();
  for (const [roleId, role] of byId(next, 'role')) {
    const now = hiddenConditions(role, schema);
    if (now.length === 0) continue;
    const prev = old().roles.get(roleId);
    const already = new Set(
      prev === undefined ? [] : hiddenConditions(prev, old().schema).map(conditionKey),
    );
    const found = now
      .filter((c) => !already.has(conditionKey(c)))
      .map((c) => ({
        code: ROLE_CONDITION_HIDDEN as typeof ROLE_CONDITION_HIDDEN,
        roleId,
        ...c,
        reaches: reachesOf(role, c),
      }));
    if (found.length > 0) changed.set(roleId, found);
  }
  return changed;
}

/**
 * What an upgrade or a rollback should say and does not refuse (TUI04S01e, TUI04S01f;
 * configuration.md §10.7): one notice for each condition of `changed` (`changedRoleConditions` of
 * the same input) and each thing that acts as its role: the live, enabled workflows of `after` that
 * run as it, whoever wrote the workflow or the role, and `acting`, the tenant's live API keys and
 * webhooks, which the caller read (`actingAsRoles`). A condition `issues` (`workflowUpgradeIssues`
 * of the same input) refuses a workflow for is not told of that workflow again. Workflows in the
 * order of `effectiveConfig(after)`, then `acting` in its order; each by type, action and field.
 */
export function roleConditionNotices(
  input: WorkflowUpgradeInput,
  issues: readonly ConfigIssue[] = workflowUpgradeIssues(input),
  acting: readonly ActingAsRole[] = [],
  changed: ReadonlyMap<string, readonly RoleConditionFound[]> = changedRoleConditions(input),
): RoleConditionNotice[] {
  if (changed.size === 0) return [];
  const notices: RoleConditionNotice[] = [];
  for (const w of effectiveConfig(input.after).objects) {
    if (w.kind !== 'workflow' || w.body.enabled !== true || w.body.runAs?.kind !== 'role') continue;
    const refused = refusedConditions(issues, `objects.${w.id}`);
    for (const found of changed.get(w.body.runAs.roleId) ?? []) {
      if (!refused.has(conditionKey(found))) notices.push({ workflowId: w.id, ...found });
    }
  }
  for (const { kind, id, name, roleId } of acting) {
    for (const found of changed.get(roleId) ?? []) {
      notices.push({ acting: { kind, id, name }, ...found });
    }
  }
  return notices;
}
