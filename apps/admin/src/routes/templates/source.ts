// What the admin app gives the builder to edit a template draft (step S072), the three props of
// `Builder` of its own: `source`, `api` and `previewApi`. The tenant API is never called.
//   - `source` is a `DraftSource` over `templates.draftGet`, `draftApply` and `publish`. A template
//     has no `draft_rev` (configuration.md §9.4), so `rev` is a counter this module raises with
//     every write; the preview draws again when it changes. A template has no versions of the
//     builder's kind (they are on the detail screen) and no discard (§9.3). `propose` asks
//     `templates.aiPropose` for proposed operations and applies none.
//   - `api` answers `me.get` in the shape of the tenant contract with every feature key, as a
//     template is not bound to one plan; the staff member holds every role of the draft.
//   - `previewApi` adds `config.resolved()`: the draft alone as a stack of its one layer under the
//     empty document (§3.1, §5), with every feature on, so every page can be drawn. A template has
//     no records, so its `records` calls answer empty.
import {
  allGrants,
  type BuilderApi,
  type DraftSource,
  type DraftState,
  type PreviewApi,
  type Proposal,
  type ProposeRequest,
  sameDocument,
} from '@erp/builder';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigLimits,
  FEATURE_KEYS,
  resolveConfig,
} from '@erp/config';
import { api } from '../../api';

type Me = Awaited<ReturnType<BuilderApi['me']['get']>>;

/** The catalog texts the editor shows as errors; read when needed, in the current language. */
export interface EditorTexts {
  discardRefused(): string;
  recordsRefused(): string;
  themeUploadRefused(): string;
}

export interface TemplateEditor {
  source: DraftSource;
  api: BuilderApi;
  previewApi: PreviewApi;
}

/** The editor of a template keeps to no size limit (configuration.md §6.7). */
const NO_LIMITS: ConfigLimits = {
  objects: Number.POSITIVE_INFINITY,
  rolesPerItem: Number.POSITIVE_INFINITY,
  pageNodes: Number.POSITIVE_INFINITY,
  navDepth: Number.POSITIVE_INFINITY,
};

const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

export function templateEditor(templateId: string, texts: EditorTexts): TemplateEditor {
  let rev = 0;

  const state = (d: Awaited<ReturnType<typeof api.templates.draftGet>>): DraftState => ({
    open: d.open,
    baseVersion: d.baseVersion ?? 0,
    rev,
    doc: d.doc as unknown as ConfigDoc,
    layers: [],
    issues: d.issues,
    // A template is not limited in size (configuration.md §6.7).
    limits: NO_LIMITS,
    // Staff are checked by their own permissions; the builder shows them everything.
    grants: allGrants(),
  });

  const source: DraftSource = {
    // A template's own keys never start with `x_` (configuration.md §1.4).
    keyPrefix: '',
    async load() {
      return state(await api.templates.draftGet({ templateId }));
    },
    async apply(current, ops) {
      const draft = await api.templates.draftApply({
        templateId,
        ops: ops as unknown as Record<string, unknown>[],
        draftRev: current.rev,
      });
      rev += 1;
      return state(draft);
    },
    async discard() {
      throw new Error(texts.discardRefused());
    },
    async publish() {
      await api.templates.publish({ templateId });
      rev += 1;
    },
    // The builder help on the template draft (design part 13, 2.32): a proposal only; applying it
    // stays `apply` (`templates.draftApply`). A template has no revision to send.
    async propose(_current: DraftState, request: ProposeRequest): Promise<Proposal> {
      const { ops, summary, issues, doc } = await api.templates.aiPropose({
        templateId,
        description: request.description,
        focus: request.focus,
        ...(request.pageId ? { pageId: request.pageId } : {}),
      });
      return { ops, summary, issues, doc };
    },
    async isCurrent(current) {
      const draft = await api.templates.draftGet({ templateId });
      return sameDocument(draft.doc as unknown as ConfigDoc, current.doc);
    },
  };

  /** The draft as the one layer of a stack, read by every staff member who may edit it. */
  async function resolved() {
    const [staff, draft] = await Promise.all([
      api.staff.me(),
      api.templates.draftGet({ templateId }),
    ]);
    const doc = draft.doc as unknown as ConfigDoc;
    const roleIds = doc.objects.filter((o) => o.kind === 'role').map((o) => o.id);
    const config = resolveConfig(
      { layers: [{ templateId, version: draft.version, doc }], doc: EMPTY, features: FEATURE_KEYS },
      roleIds,
      { id: staff.staffId },
    );
    // Whoever edits a template publishes it, whether or not one of its roles may: without the
    // grant a proposal's preview leaves out the fields and views the proposal adds.
    const grants = { ...config.grants, 'config.publish': true };
    return { staff, version: draft.version, config: { ...config, grants } };
  }

  const me = async (): Promise<Me> => {
    const { staff, version, config } = await resolved();
    return {
      user: { id: staff.staffId, email: '', name: staff.roleKey },
      tenant: { id: templateId, name: templateId, subdomain: '' },
      roles: config.roles,
      grants: config.grants,
      features: [...FEATURE_KEYS],
      permissionsVersion: rev,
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
    // The default `tenantSource` is the only caller, and `source` replaces it.
    builder: new Proxy({} as BuilderApi['builder'], {
      get: (_target, name) => {
        // A template's theme is edited without files: the editor shows this text.
        if (name === 'themeUpload') return refuseUpload;
        throw new Error(`the tenant builder API is not used for a template: ${String(name)}`);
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
