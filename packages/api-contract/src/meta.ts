// The `meta` every procedure carries (docs/ARCHITECTURE.md section 4, item 7) and the one builder
// procedures start from, so none can be written without a feature key and a scope.
import type { FeatureKey } from '@erp/config';
import type { ModuleViewSpec } from '@erp/module-registry';
import type { GrantKey } from '@erp/permissions';
import { ContractProcedure, oc } from '@orpc/contract';
import { ERRORS } from './errors.ts';
import type { QuotaKey } from './quota.ts';
import { viewSchemas } from './schemas/views.ts';

/**
 * What a procedure does (docs/design/part-01.md 2.5): `read` only reads, `change` changes data of
 * the workspace, `spend` costs money per call (the AI). A workspace in the read-only stage
 * (`restricted`) answers only `read` procedures and the lock-exempt ones.
 */
export const EFFECTS = ['read', 'change', 'spend'] as const;
export type ProcedureEffect = (typeof EFFECTS)[number];

/** `tenant`: on a tenant host, signed in. `app`: on `app.<domain>`, no tenant. `public`: no session. */
export const SCOPES = ['tenant', 'app', 'public'] as const;
export type ProcedureScope = (typeof SCOPES)[number];

export interface ProcedureMeta {
  /** A key of `FEATURES`; a tenant without it gets `NOT_FOUND`, like an unknown path. */
  feature: FeatureKey;
  scope: ProcedureScope;
  /**
   * Answers whatever the tenant's non-payment stage: while the workspace is shut, every other
   * procedure gets `TENANT_LOCKED`; while it is read-only, every other procedure that is not
   * `read` gets `TENANT_READ_ONLY`.
   */
  lockExempt?: boolean;
  /**
   * What the procedure does. In the read-only stage only `read` (and lock-exempt) procedures
   * answer; a procedure without `effect` counts as `change`, so a procedure nobody classified is
   * refused there. Every procedure of the contract sets it (packages/server/test/billing-stage).
   */
  effect?: ProcedureEffect;
  /**
   * A grant the user must hold (permissions.md); without it the answer is `FORBIDDEN`. A list
   * means "any of them"; an empty list refuses everyone.
   */
  grant?: GrantKey | readonly GrantKey[];
  /**
   * The quota the procedure grows (`QUOTA_SITES` of `quota.ts`, design part 6, 2.12). After the
   * feature check and the grant, a call is refused with `402 QUOTA_EXCEEDED` while the tenant's
   * measured amount is at or above its limit (in `enforce` mode; `observe` only counts it).
   */
  quota?: QuotaKey;
  /**
   * `lazy`: the handler builds the member's access itself, only when it needs it (configuration,
   * policy and record store are not loaded before it runs; the session, the tenant's state, its
   * stage and the feature are checked as for any procedure). Only `changes.since` sets it
   * (docs/design/part-06.md 2.3): the request path refuses at startup a lazy procedure with a
   * `grant` (the grant check reads the access), outside scope `tenant`, or of any other path.
   */
  access?: 'lazy';
  /**
   * Callable with an API key under `/api/v1` (T09A). The rule, enforced by the check `public-api`:
   * a public procedure fails when `scope !== 'tenant'`, when `grant !== undefined` (an empty list
   * too), or when `lockExempt === true`. Once exported, a public procedure is kept for 365 days
   * (`pnpm check:contract`).
   */
  publicApi?: true;
}

/** The start of every procedure: its meta and the error codes of `errors.ts`. */
export function procedure(meta: ProcedureMeta) {
  return oc.$meta<ProcedureMeta>(meta).errors(ERRORS);
}

/** What `viewProcedure` fixes, or what no view may have: a view only reads, for a signed-in member. */
const NOT_FOR_VIEWS = ['scope', 'effect', 'lockExempt', 'quota', 'publicApi'] as const;
type NotForViews = (typeof NOT_FOR_VIEWS)[number];
/** The meta of the procedure a view stands for, without the members of `NOT_FOR_VIEWS`. */
export type ViewMeta = Omit<ProcedureMeta, NotForViews> & { [K in NotForViews]?: never };

/**
 * The procedure of a view, `views.<module>.<name>` (design part 60, 4.2): scope `tenant`, effect
 * `read`, input and output from the spec. A refused input answers `VALIDATION` with `path` and
 * `code` (packages/server/src/module-views/input.ts). It throws for a member of `NOT_FOR_VIEWS` and
 * for a spec of another procedure. What it gives is no builder, so that nothing is changed after it.
 */
export function viewProcedure<const S extends ModuleViewSpec>(meta: ViewMeta, spec: S) {
  for (const member of NOT_FOR_VIEWS) {
    if (Object.hasOwn(meta, member)) {
      throw new Error(`${spec.procedure}: the meta of a view may not name "${member}"`);
    }
  }
  const { input, output } = viewSchemas(spec);
  const built = procedure({ ...meta, scope: 'tenant', effect: 'read' })
    .input(input)
    .output(output);
  return new ContractProcedure(built['~orpc']);
}
