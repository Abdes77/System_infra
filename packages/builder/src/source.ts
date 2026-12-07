// Where the builder's document lives. The page editor reads and writes only through a
// `DraftSource`: for a tenant it is the draft of the `builder` procedures (`tenantSource`); the
// admin app passes another source for a template draft.
import type { TenantContract } from '@erp/api-contract';
import type { ConfigDoc, ConfigLayer, DraftOp } from '@erp/config';
import type { ContractRouterClient } from '@orpc/contract';

type TenantApi = ContractRouterClient<TenantContract>;

/** The part of the tenant API the builder calls. */
export type BuilderApi = Pick<TenantApi, 'me' | 'builder'> & Partial<Pick<TenantApi, 'members'>>;

export interface DraftIssue {
  path: string;
  code: string;
  message?: string | undefined;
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
  rollback?(toVersion: number, note?: string): Promise<void>;
}

/** The tenant's draft through the API (`builder.draftGet`, `draftApply`, `draftDiscard`, `publish`). */
export function tenantSource(api: Pick<BuilderApi, 'builder' | 'members'>): DraftSource {
  const view = (
    d: {
      open: boolean;
      baseVersion: number;
      rev: number;
      doc: unknown;
      issues: DraftIssue[];
    },
    layers: ConfigLayer[],
  ): DraftState => ({
    open: d.open,
    baseVersion: d.baseVersion,
    rev: d.rev,
    doc: d.doc as ConfigDoc,
    layers,
    issues: d.issues,
  });
  return {
    async load() {
      const { draft, layers } = await api.builder.draftGet();
      return view(draft, layers);
    },
    async apply(state, ops) {
      return view(
        await api.builder.draftApply({ expectedRev: state.rev, ops: ops as never }),
        state.layers,
      );
    },
    async discard(state) {
      return view(await api.builder.draftDiscard({ expectedRev: state.rev }), state.layers);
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
    async rollback(toVersion, note) {
      await api.builder.rollback({ toVersion, ...(note ? { note } : {}) });
    },
  };
}
