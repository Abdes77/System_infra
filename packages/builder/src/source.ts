// Where the builder's document lives. The page editor reads and writes only through a
// `DraftSource`: for a tenant it is the draft of the `builder` procedures (`tenantSource`); the
// admin app passes another source for a template draft.
import type { TenantContract } from '@erp/api-contract';
import type { ConfigDoc, ConfigLayer, DraftOp } from '@erp/config';
import type { ContractRouterClient } from '@orpc/contract';

type TenantApi = ContractRouterClient<TenantContract>;

/** The part of the tenant API the builder calls. */
export type BuilderApi = Pick<TenantApi, 'me' | 'builder'>;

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

export interface DraftSource {
  load(): Promise<DraftState>;
  /** Applies the operations to the state; resolves to the state after them. */
  apply(state: DraftState, ops: DraftOp[]): Promise<DraftState>;
  /** Drops the draft; resolves to the published version as the new state. */
  discard(state: DraftState): Promise<DraftState>;
  /** Publishes the draft; the caller loads again after. */
  publish(state: DraftState, note?: string): Promise<void>;
}

/** The tenant's draft through the API (`builder.draftGet`, `draftApply`, `draftDiscard`, `publish`). */
export function tenantSource(api: Pick<BuilderApi, 'builder'>): DraftSource {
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
  };
}
