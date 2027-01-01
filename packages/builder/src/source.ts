// Where the builder's document lives. The page editor reads and writes only through a
// `DraftSource`: for a tenant it is the draft of the `builder` procedures (`tenantSource`); the
// admin app passes another source for a template draft.
import type { TenantContract } from '@erp/api-contract';
import {
  type BuilderFocus,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigLimits,
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  type Grants,
} from '@erp/config';
import { canonicalJson } from '@erp/workflow/canonical';
import type { ContractRouterClient } from '@orpc/contract';
import { noGrants } from './access.ts';

type TenantApi = ContractRouterClient<TenantContract>;

/**
 * The part of the tenant API the builder calls. `config` says what of the published configuration
 * the person sees; without it (the staff app) nothing is hidden from them.
 */
export type BuilderApi = Pick<TenantApi, 'builder'> & {
  me: Pick<TenantApi['me'], 'get'>;
} & Partial<
    Pick<
      TenantApi,
      | 'config'
      | 'members'
      | 'aiBuilder'
      | 'formulas'
      | 'workflows'
      | 'people'
      | 'connections'
      | 'org'
    >
  >;

type ProposeOutput = Awaited<ReturnType<TenantApi['aiBuilder']['propose']>>;

/** What the person asks the builder's help for; the draft's `rev` is added from the state. */
export interface ProposeRequest {
  description: string;
  focus: BuilderFocus;
  pageId?: string;
}

/** Proposed operations, a summary, the issues left and the draft after them; never applied. */
export type Proposal = ProposeOutput;

export interface DraftIssue {
  path: string;
  code: string;
  message?: string | undefined;
  /** The field that a role opens (`field_opened`). */
  fieldId?: string | undefined;
}

/** The document being edited, the template layers under it and the version it stands on. */
export interface DraftState {
  /** Whether a draft is open; without one this is the published version. */
  open: boolean;
  /** The version the draft is based on; `publish` names it. */
  baseVersion: number;
  /** Rises with every write; every write names the one it saw. */
  rev: number;
  doc: ConfigDoc;
  layers: ConfigLayer[];
  issues: DraftIssue[];
  /**
   * The fair-use limits of the tenant (configuration.md §6.7), from the draft view; absent: the
   * defaults. A template source sets none that bind (a template is not limited).
   */
  limits?: ConfigLimits;
  /**
   * The user's grants: which sections show and whether publishing, discarding and rolling back
   * do. For a tenant the published grants of `me.get`; a staff or template source: every key.
   */
  grants: Grants;
}

/** The fair-use limits the editors keep to: the state's, else the defaults. */
export function limitsOf(state: Pick<DraftState, 'limits'> | null | undefined): ConfigLimits {
  return state?.limits ?? DEFAULT_CONFIG_LIMITS;
}

/**
 * Whether two documents hold the same: the order of the members of an object does not count (the
 * answer of a write may order them otherwise than the stored draft), the order of a list does.
 */
export function sameDocument(a: ConfigDoc, b: ConfigDoc): boolean {
  return canonicalJson(a) === canonicalJson(b);
}

/** A published version of the workspace's configuration, as the version history lists it. */
export interface VersionEntry {
  version: number;
  source: 'provision' | 'publish' | 'rollback' | 'upgrade';
  note: string | null;
  /** ISO time in UTC. */
  createdAt: string;
  /** The user id of the author; null for the system or staff. */
  createdBy: string | null;
  /** The name of the author when it is known (the members list says it), else null. */
  author: string | null;
}

export interface DraftSource {
  /**
   * The start of the key of an object the editor adds. Absent: `x_`, which keys of a tenant's own
   * objects start with; a template's keys never do (configuration.md §1.4), so its source says ''.
   */
  keyPrefix?: string;
  /** The draft already loaded (a route loader's): the store starts ready with it, loading nothing. */
  initial?: DraftState;
  /** The error of a load already made: the store starts failed with it, loading nothing. */
  initialError?: string;
  load(): Promise<DraftState>;
  /** Applies the operations to the state; resolves to the state after them. */
  apply(state: DraftState, ops: DraftOp[]): Promise<DraftState>;
  /** Drops the draft; resolves to the published version as the new state. */
  discard(state: DraftState): Promise<DraftState>;
  /** Publishes the draft; the caller loads again after. */
  publish(state: DraftState, note?: string): Promise<void>;
  /** The published versions, newest first. Absent for a document without versions (a template). */
  versions?(): Promise<VersionEntry[]>;
  /** Writes a new version that copies `toVersion`; an open draft is rebased onto it. */
  rollback?(toVersion: number, expectedVersion: number, note?: string): Promise<void>;
  /**
   * Proposes operations for the state's draft; applies nothing (applying is `apply`). Absent when
   * the source does not offer it (the workspace lacks `ai.builder`).
   */
  propose?(state: DraftState, request: ProposeRequest): Promise<Proposal>;
  /**
   * Whether `state` is still the stored draft. Absent: every write names its revision, so `apply`
   * refuses a stale one with `CONFLICT`. A source whose document has no revision compares the
   * documents (`sameDocument`).
   */
  isCurrent?(state: DraftState): Promise<boolean>;
}

export interface TenantSourceOptions {
  /** The grants to use instead of the ones `api.me.get()` answers (staff: every key). */
  grants?: Grants;
  /** The features of the workspace (`me.features`); `propose` exists only with `ai.builder`. */
  features?: readonly string[];
}

/**
 * The tenant's draft through the API (`builder.draftGet`, `draftApply`, `draftDiscard`,
 * `publish`). The grants of the state come from `api.me.get()` (the user's published grants),
 * read on every load, unless `options.grants` names them; without either, none.
 */
export function tenantSource(
  api: Pick<BuilderApi, 'builder' | 'members' | 'aiBuilder'> & Partial<Pick<BuilderApi, 'me'>>,
  options: TenantSourceOptions = {},
): DraftSource {
  const view = (
    d: {
      open: boolean;
      baseVersion: number;
      rev: number;
      doc: unknown;
      issues: DraftIssue[];
      limits?: ConfigLimits | undefined;
    },
    layers: ConfigLayer[],
    grants: Grants,
  ): DraftState => ({
    open: d.open,
    baseVersion: d.baseVersion,
    rev: d.rev,
    doc: d.doc as ConfigDoc,
    layers,
    issues: d.issues,
    ...(d.limits ? { limits: d.limits } : {}),
    grants,
  });
  const grantsNow = async (): Promise<Grants> => {
    if (options.grants) return { ...options.grants };
    if (!api.me) return noGrants();
    return { ...noGrants(), ...(await api.me.get()).grants };
  };
  const aiBuilder = api.aiBuilder;
  const proposes = options.features?.includes('ai.builder') === true && aiBuilder !== undefined;
  return {
    async load() {
      const [{ draft, layers }, grants] = await Promise.all([api.builder.draftGet(), grantsNow()]);
      return view(draft, layers, grants);
    },
    async apply(state, ops) {
      return view(
        await api.builder.draftApply({ expectedRev: state.rev, ops: ops as never }),
        state.layers,
        state.grants,
      );
    },
    async discard(state) {
      return view(
        await api.builder.draftDiscard({ expectedRev: state.rev }),
        state.layers,
        state.grants,
      );
    },
    async publish(state, note) {
      await api.builder.publish({
        baseVersion: state.baseVersion,
        expectedRev: state.rev,
        ...(note ? { note } : {}),
      });
    },
    async versions() {
      const { versions } = await api.builder.versions();
      // The members list names the authors; it needs a grant the builder's user may lack.
      const names = new Map<string, string>();
      try {
        const listing = await api.members?.list();
        for (const m of listing?.members ?? []) names.set(m.userId, m.name || m.email);
      } catch {
        /* authors then show without a name */
      }
      return versions.map((v) => ({
        version: v.version,
        source: v.source,
        note: v.note,
        createdAt: v.createdAt,
        createdBy: v.createdBy,
        author: v.createdBy ? (names.get(v.createdBy) ?? null) : null,
      }));
    },
    async rollback(toVersion, expectedVersion, note) {
      await api.builder.rollback({ toVersion, expectedVersion, ...(note ? { note } : {}) });
    },
    ...(proposes
      ? {
          async propose(state: DraftState, request: ProposeRequest): Promise<Proposal> {
            const { ops, summary, issues, doc } = await aiBuilder.propose({
              description: request.description,
              focus: request.focus,
              ...(request.pageId ? { pageId: request.pageId } : {}),
              draftRev: state.rev,
            });
            return { ops, summary, issues, doc };
          },
        }
      : {}),
  };
}
