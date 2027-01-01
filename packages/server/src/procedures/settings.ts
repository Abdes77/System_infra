// `settings.module`: a workspace's module settings (track TSET, docs/design/part-37.md section 4;
// autobuild/SPEC.md Q37.123, Q37.125). The request path has checked the feature key
// `settings.module` and the grant `customize` before a handler runs. The tenant is the request's
// (`t.db`, `t.actor`, the per-request reader of `moduleSettingsFor`), never the input's. The
// request-facing checks of the owner's `viewForUser` and `updateForUser` (unknown setting, not
// editable, invalid value, stale version) already live in the ported store and reader of
// ../settings-module, so no code is copied here; the agency and client-portal rules do not apply.
import { ForbiddenError, type Json, ValidationError } from '@erp/db';
import { hashValue, type ModuleSettings, type SettingDeclaration } from '@erp/settings-registry';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import {
  moduleSettingsFor,
  moduleSettingsRegistry,
  resetTenantValue,
  SettingConflictError,
  SettingNotEditableError,
  SettingNotFoundError,
  setTenantValue,
} from '../settings-module/index.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '../voice/settings.ts';
import { impl } from './base.ts';

registerShellEntries(
  {
    key: 'navigation',
    place: 'settings',
    labelKey: 'shell:navigation.menu',
    icon: 'panel-left',
    opens: { route: '/settings/navigation' },
    feature: 'settings.module',
    right: 'customize',
    order: 50,
  },
  {
    key: 'modules',
    place: 'settings',
    labelKey: 'billing:links.modules',
    icon: 'boxes',
    opens: { route: '/settings/modules' },
    feature: 'settings.module',
    right: 'customize',
    order: 55,
    soldApart: { aboutKey: 'shell:moduleSettings.locked.what' },
  },
  {
    key: 'personal',
    place: 'settings',
    labelKey: 'shell:personal.menu',
    icon: 'pen-line',
    opens: { route: '/settings/personal' },
    // Not `personal.share`: alone it shows nothing on the page (C47-6).
    feature: ['personal.layout', 'personal.fields', 'personal.pages'],
    needs: 'settings.module',
    right: 'customize',
    order: 57,
  },
);

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract's error for a refusal of the store or reader; anything else is thrown as it is. */
function mapped(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof SettingNotFoundError) return raise.NOT_FOUND?.() ?? error;
  if (error instanceof SettingNotEditableError || error instanceof ForbiddenError) {
    return raise.FORBIDDEN?.() ?? error;
  }
  if (error instanceof SettingConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  if (error instanceof ValidationError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
  }
  return error;
}

/** Runs a store call and answers its refusals with the contract's errors. */
async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapped(errors, error);
  }
}

/**
 * Whether voice recordings are kept is the workspace's own decision (Q46.77): staff signed in as a
 * member may not take it, neither on nor off nor back to the default. This one key only (TAS3S08).
 */
function refuseStaffOnRecordings(t: TenantContext, module: string, key: string): void {
  if (!t.session.supportStaffId) return;
  if (module === ASSISTANT_MODULE && key === VOICE_KEEP_RECORDINGS) throw new ForbiddenError();
}

/** A field description as plain JSON (no `undefined` members). */
const asJson = (value: unknown): Record<string, Json> =>
  JSON.parse(JSON.stringify(value)) as Record<string, Json>;

/**
 * The settings of a module a tenant may know of: what only staff know of (`staffOnly`) is left out.
 * Null for a module of nothing else, which is an unknown one to every tenant.
 */
function shownTo(declared: ModuleSettings): readonly SettingDeclaration[] | null {
  const shown = declared.settings.filter((declaration) => !declaration.staffOnly);
  return shown.length === 0 && declared.settings.length > 0 ? null : shown;
}

/**
 * What `settings.module.get` answers for one module of the request's tenant. What a tenant may not
 * know of (`shownTo`) is also left out of the issues and of the hash, from which a choice of three
 * would be guessed at once.
 */
async function viewOf(t: TenantContext, module: string) {
  // An unknown module is `SettingNotFoundError` here, before anything is read.
  const declared = moduleSettingsRegistry().module(module);
  if (declared === undefined) throw new SettingNotFoundError();
  const shown = shownTo(declared);
  if (shown === null) throw new SettingNotFoundError();
  const view = await moduleSettingsFor(t).view(module);
  const entries = new Map(view.entries.map((entry) => [entry.key, entry]));
  return {
    module: declared.module,
    hash: hashValue(Object.fromEntries(shown.map(({ key }) => [key, entries.get(key)?.value]))),
    settings: shown.map((declaration) => {
      const entry = entries.get(declaration.key);
      if (entry === undefined) throw new Error('module view without a declared setting');
      return {
        key: declaration.key,
        labelKey: declaration.labelKey,
        helpKey: declaration.helpKey,
        field: asJson(declaration.field.description),
        default: declaration.default,
        scopes: [...declaration.scopes],
        tenantEditable: declaration.tenantEditable,
        value: entry.value,
        source: entry.source,
        inherited: entry.inherited,
        tenant: entry.tenant,
        tenantVersion: entry.tenantVersion,
      };
    }),
    issues: view.issues
      .filter((issue) => declared.find(issue.key)?.staffOnly !== true)
      .map((issue) => ({
        layer: issue.layer,
        key: issue.key,
        reason: issue.reason,
        codes: issue.problems.map((problem) => problem.code),
      })),
  };
}

export const settings = {
  module: {
    // Every registered module `get` answers for (`shownTo`): a declaration names no feature key and
    // no right of its own, so the feature and the grant checked on the request path are the rest of
    // the rule here, as they are for `get`. Declarations only; no tenant row is read.
    list: impl.settings.module.list.handler(async ({ context }) => {
      // Refuses a context without a workspace and a member, as `get`, `set` and `reset` do.
      tenantContext(context);
      return {
        modules: moduleSettingsRegistry()
          .modules()
          .flatMap((declared) => {
            const shown = shownTo(declared);
            if (shown === null) return [];
            return {
              module: declared.module,
              settings: shown.length,
              editable: shown.filter((setting) => setting.tenantEditable).length,
            };
          }),
      };
    }),

    get: impl.settings.module.get.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () => viewOf(t, input.module));
    }),

    set: impl.settings.module.set.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        refuseStaffOnRecordings(t, input.module, input.key);
        return setTenantValue(t.db, t.actor, {
          module: input.module,
          key: input.key,
          value: input.value,
          expectedVersion: input.expectedVersion,
        });
      });
    }),

    reset: impl.settings.module.reset.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        refuseStaffOnRecordings(t, input.module, input.key);
        return resetTenantValue(t.db, t.actor, {
          module: input.module,
          key: input.key,
          expectedVersion: input.expectedVersion,
        });
      });
    }),
  },
};
