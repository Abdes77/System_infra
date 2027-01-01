// What a role opens by its id alone (permissions.md §2.16): something of the published configuration
// lists the roles that have it, and no grant, rule or field of the role's own body says so. `covers`
// (§2.14) compares bodies and cannot see it, so the delegation rule (./delegation.ts) asks here as
// well: who hands such a role out, or takes it away, has the same by a role of their own.
//
// Every kind of object that can name a role is in `NAMED_ROLES_OPEN` and every step of a workflow in
// `listsOf`, so a new one does not compile until somebody decided what it opens. Tenant data that
// names roles: a webhook endpoint and an API key act as their role on records, and are judged when
// they are made (`run_as_exceeds`); the roles that may work offline open no record their holder does
// not read online. Pure: no I/O.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigStack,
  type EffectiveConfig,
  type LiveObject,
  type ObjectKind,
} from '@erp/config';
import { buildAccessPolicy, grantsOf, type RoleDef } from '@erp/permissions';
import type { Step } from '@erp/workflow';
import { workflowPublishIssues } from './workflows/publish-check.ts';

/** Nobody's id: a rule for one's own records is a condition whoever holds it. */
const NOBODY_ID = '00000000-0000-7000-8000-000000000000';

/** One thing that some roles have by their ids. */
interface Opening {
  /** The roles that have it. */
  roles: readonly string[];
  /** The roles whose holder has as much: these, and those that have it sooner. */
  enough: readonly string[];
  /** The workflow it is of; absent for a data source. */
  workflow?: LiveObject<'workflow'>;
}

/**
 * Whether a kind of object gives those it names by role something that no right of theirs gives.
 * `false` where the list says only what is drawn: pages, menu entries, blocks and views are layout,
 * not access (configuration.md §5.6), and all they show is read with the person's own rights. A role
 * names record types and a page, never a role; the other kinds name none.
 */
const NAMED_ROLES_OPEN: Readonly<Record<ObjectKind, boolean>> = {
  data_source: true,
  workflow: true,
  page: false,
  nav_item: false,
  view: false,
  role: false,
  record_type: false,
  field: false,
  theme: false,
};

/** The lists of roles by which a step of a workflow gives something. */
function listsOf(step: Step): Pick<Opening, 'roles' | 'enough'>[] {
  switch (step.type) {
    case 'approval': {
      // Who is asked when the time is up decides as well, later than the approvers do.
      const first = step.approvers.roles ?? [];
      const later = step.escalateTo?.roles ?? [];
      return [
        { roles: first, enough: first },
        { roles: later, enough: [...first, ...later] },
      ];
    }
    // A message: the author's words, and a record's name only as the reader's own rights show it.
    case 'notify':
    case 'condition':
    case 'createRecord':
    case 'updateRecord':
    case 'email':
    case 'wait':
    case 'callConnector':
    case 'ai':
      return [];
  }
}

/** What an object opens to the roles it names. A disabled workflow counts: it may be enabled again. */
function openingsOf(object: LiveObject): Opening[] {
  if (!NAMED_ROLES_OPEN[object.kind]) return [];
  if (object.kind === 'data_source') {
    const roles = object.body.roles ?? [];
    return [{ roles, enough: roles }];
  }
  if (object.kind !== 'workflow') return [];
  const { trigger, steps } = object.body;
  const starts = trigger.kind === 'button' ? (trigger.roles ?? []) : [];
  return [{ roles: starts, enough: starts }, ...steps.flatMap(listsOf)].map((opening) => ({
    ...opening,
    workflow: object,
  }));
}

/**
 * The ids of those of `workflows` that the holder of `actorRoles` could publish as their own: they may
 * write workflows and publish, and the publish check finds nothing in it beyond their rights. Then
 * they could put a role of their own on its lists, and handing out one that is there gives nothing
 * more. Judged without their units and groups, which can only refuse more. All in one check.
 */
function publishableBy(
  effective: EffectiveConfig,
  workflows: ReadonlyMap<string, LiveObject<'workflow'>>,
  actorRoles: readonly RoleDef[],
): ReadonlySet<string> {
  const grants = grantsOf(actorRoles);
  if (!grants['config.edit.workflows'] || !grants['config.publish']) return new Set();
  // The whole configuration as one document, before and after these workflows are new in it: the check
  // passes over one that is published already, or that a template brought.
  const stackOf = (objects: readonly LiveObject[]): ConfigStack => ({
    layers: [],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects },
  });
  const others = effective.objects.filter((o) => !workflows.has(o.id));
  const own = [...workflows.values()].map((w) => ({ ...w, body: { ...w.body, enabled: true } }));
  const issues = workflowPublishIssues({
    holder: { policy: buildAccessPolicy(actorRoles, { id: NOBODY_ID }), grants },
    staff: false,
    activeLimit: Number.POSITIVE_INFINITY,
    before: stackOf(others),
    after: stackOf([...others, ...own]),
  });
  const refused = new Set(issues.map((issue) => issue.path));
  return new Set([...workflows.keys()].filter((id) => !refused.has(`objects.${id}`)));
}

/** The most sets of roles whose workflows are kept; the oldest goes first. */
const KEPT_MAX = 200;

/** Whether the holder of these roles has all that the role `roleId` opens by its id. */
export type HasOpenings = (actorRoles: readonly RoleDef[], roleId: string) => boolean;

/** The rule for the member roles of one published configuration. */
export function openingsIn(effective: EffectiveConfig): HasOpenings {
  const byRole = new Map<string, Opening[]>();
  const workflows = new Map<string, LiveObject<'workflow'>>();
  for (const opening of effective.objects.flatMap(openingsOf)) {
    const { roles, workflow } = opening;
    if (workflow !== undefined && roles.length > 0) workflows.set(workflow.id, workflow);
    for (const id of new Set(roles)) {
      byRole.set(id, [...(byRole.get(id) ?? []), opening]);
    }
  }
  // The roles are those of this configuration, so their ids say what they are.
  const kept = new Map<string, ReadonlySet<string>>();
  const publishable = (actorRoles: readonly RoleDef[]): ReadonlySet<string> => {
    const key = JSON.stringify(actorRoles.map((role) => role.id).sort());
    const known = kept.get(key) ?? publishableBy(effective, workflows, actorRoles);
    kept.set(key, known);
    if (kept.size > KEPT_MAX) kept.delete(kept.keys().next().value as string);
    return known;
  };
  return (actorRoles, roleId) =>
    (byRole.get(roleId) ?? []).every(
      ({ enough, workflow }) =>
        actorRoles.some((role) => enough.includes(role.id)) ||
        (workflow !== undefined && publishable(actorRoles).has(workflow.id)),
    );
}
