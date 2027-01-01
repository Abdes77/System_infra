// Formula plans and computed values in the data layer (docs/design/part-07.md 4.8, step
// T07DS13): `usePlans` loads `formulas.plans` once per configuration version, `useComputed`
// reads `records.computed` for the rows shown (in chunks of 200) and fetches again every 5
// seconds while a value is `stale` (a `job` field being recalculated). The cache keys are not
// under `records`: the device copy never stores them.
import type { ComputedState, TypePlans } from '@erp/blocks';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { POLL_MS, pollEvery } from './cache.ts';
import { toDataError } from './errors.ts';
import { computedKey, PLANS_NOT_ASKED_KEY, plansKey } from './keys.ts';
import type { RuntimeApi } from './RuntimeDataProvider.tsx';

/** The `formulas` procedure the runtime calls. */
export type FormulasApi = NonNullable<RuntimeApi['formulas']>;
type RecordsApi = Pick<RuntimeApi['records'], 'computed'>;
type PlansOutput = Awaited<ReturnType<FormulasApi['plans']>>;
type ComputedOutput = Awaited<ReturnType<RecordsApi['computed']>>;

// The hook types and the contract's answers are the same type both ways (the plan itself is
// `unknown` in the contract, a `Plan` in `@erp/blocks`): `pnpm typecheck` fails on a drift.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type ContractPlans = PlansOutput['types'][string];
type ContractRule = ContractPlans['rules'][number];
type ContractComputedField = ContractPlans['computed'][string];
export const PLANS_MATCH_CONTRACT: [
  Same<keyof TypePlans, keyof ContractPlans>,
  Same<Omit<TypePlans['computed'][string], 'plan'>, Omit<ContractComputedField, 'plan'>>,
  Same<keyof TypePlans['defaults'], keyof ContractPlans['defaults']>,
  Same<keyof TypePlans['showWhen'], keyof ContractPlans['showWhen']>,
  Same<Omit<TypePlans['rules'][number], 'plan'>, Omit<ContractRule, 'plan'>>,
] = [true, true, true, true, true];
export const COMPUTED_ENTRY_MATCHES_CONTRACT: Same<ComputedState['values'], ComputedOutput> = true;

/** Ids in one `records.computed` call (the contract's bound). */
export const COMPUTED_CHUNK = 200;
/** The period of the new reads while a value is `stale`. */
export const COMPUTED_STALE_MS = 5_000;

/** The member `formulas` of the runtime, over `formulas.plans` and `records.computed`. */
export interface FormulasAccessInput {
  formulas: FormulasApi;
  records: RecordsApi;
  tenantId: string;
  /** The configuration version of `me`: the plans are loaded again when it changes. */
  configVersion: number;
}

const hasStale = (data: ComputedOutput | undefined): boolean =>
  data !== undefined &&
  Object.values(data).some((fields) => Object.values(fields).some((entry) => entry.stale === true));

export function createFormulasAccess({
  formulas,
  records,
  tenantId,
  configVersion,
}: FormulasAccessInput) {
  return {
    /** An empty `typeId` names no type and asks nothing (`useRows` over a view). */
    usePlans(typeId: string): TypePlans | null {
      const client = useQueryClient();
      const q = useQuery(
        queryOptions({
          queryKey: typeId ? plansKey(tenantId, configVersion) : PLANS_NOT_ASKED_KEY,
          enabled: typeId !== '',
          queryFn: () => formulas.plans(),
          // The answer holds for the configuration version in the key: no polling, no refetch;
          // a failed load is tried again at the usual period (else the plans stay away until the
          // next configuration version).
          staleTime: Number.POSITIVE_INFINITY,
          refetchInterval: (query) =>
            query.state.status === 'error' ? pollEvery(client, POLL_MS) : false,
          refetchOnWindowFocus: false,
        }),
      );
      const entry = q.data?.types[typeId];
      return entry ? (entry as unknown as TypePlans) : null;
    },

    useComputed(typeId: string, ids: readonly string[]): ComputedState {
      const client = useQueryClient();
      const key = computedKey(tenantId, typeId, ids);
      const sorted = key[4];
      const reading = sorted.length > 0;
      const q = useQuery({
        queryKey: key,
        enabled: reading,
        queryFn: async (): Promise<ComputedOutput> => {
          const chunks: string[][] = [];
          for (let at = 0; at < sorted.length; at += COMPUTED_CHUNK) {
            chunks.push(sorted.slice(at, at + COMPUTED_CHUNK));
          }
          const answers = await Promise.all(
            chunks.map((chunk) => records.computed({ typeId, ids: chunk })),
          );
          return Object.assign({}, ...answers) as ComputedOutput;
        },
        refetchInterval: (query) =>
          pollEvery(client, hasStale(query.state.data) ? COMPUTED_STALE_MS : POLL_MS),
      });
      return {
        values: reading ? ((q.data ?? EMPTY) as ComputedState['values']) : EMPTY,
        loading: reading && q.isPending,
        error: q.error ? toDataError(q.error) : null,
      };
    },
  };
}

const EMPTY: ComputedState['values'] = Object.freeze({}) as ComputedState['values'];
