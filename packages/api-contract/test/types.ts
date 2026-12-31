// Compile-time proof (`pnpm typecheck`) that the Zod forms of the contract match the TypeScript
// types they stand for. Inputs: what a handler receives (`z.output`) fits what the store takes.
// Outputs: what the store returns fits what the answer accepts (`z.input`). Where the two types
// are the same in both directions, both are asserted.

import type {
  BlockNode,
  ConfigDoc,
  ConfigLayer,
  DataSourceBody,
  DraftOp,
  Json,
  ObjectBody,
  ResolvedConfig,
  ResolvedDataSource,
  ResolvedView,
  ThemeBody,
  ViewBody,
  WorkflowBody,
} from '@erp/config';
import type {
  ApplyDraftOpsInput,
  DiscardDraftInput,
  DraftView,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from '@erp/config/server';
import type { BusinessProfile, ProfileValues } from '@erp/knowledge';
import type { Grants, RoleGrants, RoleRules } from '@erp/permissions';
import type {
  ComputedValues,
  CreateInput,
  Expr,
  HistoryOptions,
  HistoryPage,
  ListQuery,
  ListResult,
  RecordRow,
  TotalsQuery,
  TotalsResult,
  UpdateInput,
} from '@erp/records';
import type { InferContractRouterInputs, InferContractRouterOutputs } from '@orpc/contract';
import type { z } from 'zod';
import type { TenantContract } from '../src/index.ts';
import type * as s from '../src/schemas/index.ts';

type Extends<A, B> = [A] extends [B] ? true : false;
type Same<A, B> = Extends<A, B> extends true ? Extends<B, A> : false;
type Assert<T extends true> = T;
type In<S extends z.ZodType> = z.input<S>;
type Out<S extends z.ZodType> = z.output<S>;
type Inputs = InferContractRouterInputs<TenantContract>;
type Outputs = InferContractRouterOutputs<TenantContract>;

type ProfileAnswer = Outputs['knowledge']['profile']['get'];
type ProfileChange = Inputs['knowledge']['profile']['update'];

export type Checks = [
  // records
  Assert<Same<Out<typeof s.exprSchema>, Expr>>,
  Assert<Same<Out<typeof s.recordRowSchema>, RecordRow>>,
  Assert<Same<Out<typeof s.listQuerySchema>, ListQuery>>,
  Assert<Same<Out<typeof s.listResultSchema>, ListResult>>,
  Assert<Same<Out<typeof s.totalsQuerySchema>, TotalsQuery>>,
  Assert<Same<Out<typeof s.totalsResultSchema>, TotalsResult>>,
  Assert<Extends<Out<typeof s.valuesPatchSchema>, CreateInput['values']>>,
  Assert<Extends<Omit<Inputs['records']['update'], 'typeId' | 'id'>, UpdateInput>>,
  Assert<Extends<Omit<Inputs['records']['create'], 'typeId'>, CreateInput>>,
  Assert<Extends<RecordRow, In<typeof s.recordRowSchema>>>,
  Assert<Same<Outputs['records']['get'], RecordRow | null>>,
  Assert<Same<Out<typeof s.recordComputedSchema>, ComputedValues>>,
  Assert<Same<Out<typeof s.historyPageSchema>, HistoryPage>>,
  Assert<Extends<Omit<Inputs['records']['history'], 'typeId' | 'id'>, HistoryOptions>>,
  // permissions
  Assert<Same<Out<typeof s.grantsSchema>, Grants>>,
  Assert<Same<Out<typeof s.roleGrantsSchema>, RoleGrants>>,
  Assert<Same<Out<typeof s.roleRulesSchema>, RoleRules>>,
  // configuration
  Assert<Same<Out<typeof s.jsonSchema>, Json>>,
  Assert<Same<Out<typeof s.blockNodeSchema>, BlockNode>>,
  Assert<Same<Out<typeof s.objectBodySchema>, ObjectBody>>,
  Assert<Same<Out<typeof s.themeBodySchema>, ThemeBody>>,
  Assert<Same<Out<typeof s.workflowBodySchema>, WorkflowBody>>,
  Assert<Same<Out<typeof s.viewBodySchema>, ViewBody>>,
  Assert<Same<Out<typeof s.dataSourceBodySchema>, DataSourceBody>>,
  Assert<Extends<Out<typeof s.draftOpSchema>, DraftOp>>,
  Assert<Extends<DraftOp, In<typeof s.draftOpSchema>>>,
  Assert<Extends<Out<typeof s.configDocSchema>, ConfigDoc>>,
  Assert<Extends<ConfigDoc, In<typeof s.configDocSchema>>>,
  Assert<Extends<ConfigDoc, In<typeof s.configLayerSchema>['doc']>>,
  Assert<Extends<Omit<ConfigLayer, 'doc'>, Omit<In<typeof s.configLayerSchema>, 'doc'>>>,
  Assert<Same<Out<typeof s.resolvedConfigSchema>, ResolvedConfig>>,
  Assert<Same<Out<typeof s.resolvedViewSchema>, ResolvedView>>,
  Assert<Same<Out<typeof s.resolvedDataSourceSchema>, ResolvedDataSource>>,
  Assert<Same<Out<typeof s.versionInfoSchema>, VersionInfo>>,
  Assert<Extends<DraftView, In<typeof s.draftViewSchema>>>,
  Assert<Extends<Inputs['builder']['draftApply'], ApplyDraftOpsInput>>,
  Assert<Extends<Inputs['builder']['draftDiscard'], DiscardDraftInput>>,
  Assert<Extends<Inputs['builder']['publish'], PublishInput>>,
  Assert<Extends<Inputs['builder']['rollback'], RollbackInput>>,
  Assert<Extends<VersionInfo, Outputs['builder']['publish']>>,
  Assert<Extends<ResolvedConfig, Outputs['config']['resolved']['config']>>,
  // knowledge: the profile, also with every field there (an optional one missing would fit), and
  // a change that names every field with its value or null, and nothing else
  Assert<Same<ProfileAnswer['fields'], BusinessProfile>>,
  Assert<Same<Required<ProfileAnswer['fields']>, Required<BusinessProfile>>>,
  Assert<Same<Outputs['knowledge']['profile']['update'], ProfileAnswer>>,
  Assert<
    Same<Required<ProfileChange['fields']>, { [K in keyof ProfileValues]: ProfileValues[K] | null }>
  >,
  Assert<Same<keyof ProfileChange, 'expectedVersion' | 'fields'>>,
];
