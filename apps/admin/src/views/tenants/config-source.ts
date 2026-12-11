// What the admin app gives the builder to edit one tenant's configuration (step S074): the three
// props of `Builder` of its own, over `tenantConfig.*` of the staff API. The tenant API is never
// called.
//   - `source` is the tenant's `DraftSource` (`tenantSource`) over an adapter that calls
//     `tenantConfig.*` for this tenant, so it has the version history and the rollback of the
//     builder too.
//   - `api` answers `me.get` in the shape of the tenant contract with the features that are on for
//     this tenant (`overrides.get`), which decide the blocks the builder offers; the staff member
//     holds every role of the configuration.
//   - `previewApi` adds `config.resolved()`: the draft over its template layers, resolved for the
//     features of the tenant. It gets no tenant records: the staff contract has no procedure that
//     reads them, so the data hooks of the preview return empty results.
import {
  allGrants,
  type BuilderApi,
  type DraftSource,
  type PreviewApi,
  tenantSource,
} from '@erp/builder';
import { type ConfigDoc, type ConfigLayer, effectiveConfig, resolveConfig } from '@erp/config';
import { api } from '../../api';

type Me = Awaited<ReturnType<BuilderApi['me']['get']>>;

/** The catalog texts the editor shows as errors; read when needed, in the current language. */
export interface EditorTexts {
  recordsRefused(): string;
  themeUploadRefused(): string;
}

export interface TenantEditor {
  source: DraftSource;
  api: BuilderApi;
  previewApi: PreviewApi;
}

export function tenantEditor(tenantId: string, texts: EditorTexts): TenantEditor {
  /** The tenant `builder` procedures, on the staff API for this tenant. */
  const builder = {
    draftGet: () => api.tenantConfig.draftGet({ tenantId }),
    draftApply: (input: object) => api.tenantConfig.draftApply({ tenantId, ...input } as never),
    draftDiscard: (input: object) => api.tenantConfig.draftDiscard({ tenantId, ...input } as never),
    publish: (input: object) => api.tenantConfig.publish({ tenantId, ...input } as never),
    versions: () => api.tenantConfig.versions({ tenantId }),
    rollback: (input: object) => api.tenantConfig.rollback({ tenantId, ...input } as never),
  } as unknown as BuilderApi['builder'];
  // Staff are checked by their permission `config.edit`; the builder shows them every section.
  const source = tenantSource({ builder }, { grants: allGrants() });

  /** The draft over its layers, resolved for the features that are on for the tenant. */
  async function resolved() {
    const [staff, found, overrides, tenant] = await Promise.all([
      api.staff.me(),
      api.tenantConfig.draftGet({ tenantId }),
      api.overrides.get({ tenantId }),
      api.tenants.get({ tenantId }),
    ]);
    const { draft, layers } = found as unknown as {
      draft: { baseVersion: number; doc: ConfigDoc };
      layers: ConfigLayer[];
    };
    const features = overrides.features.filter((f) => f.enabled).map((f) => f.key);
    const input = { layers, doc: draft.doc, features };
    const roleIds = effectiveConfig(input)
      .objects.filter((o) => o.kind === 'role')
      .map((o) => o.id);
    const config = resolveConfig(input, roleIds, { id: staff.staffId });
    return { staff, tenant, features, version: draft.baseVersion, config };
  }

  const me = async (): Promise<Me> => {
    const { staff, tenant, features, version, config } = await resolved();
    return {
      user: { id: staff.staffId, email: '', name: staff.roleKey },
      tenant: { id: tenantId, name: tenant.name, subdomain: tenant.subdomain },
      roles: config.roles,
      grants: config.grants,
      features,
      permissionsVersion: 0,
      configVersion: version,
      billingAlert: null,
      locked: false,
      support: null,
    };
  };

  const refuse = async (): Promise<never> => {
    throw new Error(texts.recordsRefused());
  };

  const refuseUpload = async (): Promise<never> => {
    throw new Error(texts.themeUploadRefused());
  };

  const builderApi: BuilderApi = {
    me: { get: me },
    builder: new Proxy({} as BuilderApi['builder'], {
      get: (_target, name) => {
        // The staff API has no upload of theme files: the editor shows this text.
        if (name === 'themeUpload') return refuseUpload;
        throw new Error(`the tenant builder API is not used by the staff editor: ${String(name)}`);
      },
    }),
  };

  const previewApi: PreviewApi = {
    me: builderApi.me,
    records: {
      list: async () => ({ rows: [], nextCursor: null }),
      get: async () => null,
      totals: async () => ({ groups: [], truncated: false }),
      labels: async () => ({}),
      // No record, so no value computed on read.
      computed: async () => ({}),
      create: refuse,
      update: refuse,
      remove: refuse,
      exportCsv: refuse,
      importCsv: refuse,
      search: refuse,
      // The preview has no records, so no record has a history either.
      history: async () => ({ entries: [] }),
      // Nothing is enforced in a preview, and nothing can be checked again.
      uniqueStatus: async () => ({ fields: [] }),
      uniqueRecheck: refuse,
    },
    config: {
      async resolved() {
        const { version, config } = await resolved();
        return { version, config };
      },
    },
  };

  return { source, api: builderApi, previewApi };
}
