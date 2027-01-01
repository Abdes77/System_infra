// @erp/config/server: the tenant configuration store (docs/contracts/configuration.md §7).
// Server only. The loader (S034) gives `loadAccess` to the request context. The eight store
// functions come from the dispatcher (`store.ts`), which calls the store of the tenant's form.

export { portalConfigFeatures, portalFeaturesOf } from '../portal.ts';
// What the store calculates as the system, for the portal: asked again by the check of a rule.
export { readsAllOf } from '../portal-policy.ts';
// Server only: the pages of a resolved configuration before §5.9 (the print path's templates).
export { pagesAsStored } from '../resolve.ts';
export type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  CommitVersionOptions,
  DiscardDraftInput,
  DraftOpsCheck,
  DraftOpsTarget,
  DraftView,
  PastStack,
  PublishCheck,
  PublishCheckInput,
  PublishCheckTx,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';
// What a rollback would take out of sight (§7.15), and its refusal.
export {
  LAYER_COUNT_MAX,
  type LayerData,
  type LayerDataIssue,
  type LayerDataOptions,
  LayerHasDataError,
  leavingLayersWithData,
} from './layer-data.ts';
// The one door for the text of a layer; what is written in one is for the stores alone.
export {
  deepFreeze,
  type LayerSource,
  layerRefsOf,
  layersOf,
  MissingLayerError,
} from './layers.ts';
export type {
  Access,
  LoadAccessInput,
  LoadConfigOptions,
  LoadedConfig,
  PreviewOptions,
} from './loader.ts';
export {
  holderAttributes,
  loadAccess,
  loadConfigInput,
  loaderStats,
  loadTheme,
  publishedVersionIn,
  resetLoaderCaches,
  roleExpansionStats,
  rolesOf,
  roleVarsUsed,
  toSchemaView,
} from './loader.ts';
export {
  type LoadPortalAccessInput,
  loadPortalAccess,
  type PortalAccess,
} from './portal.ts';
export {
  creatorCoversLinkRole,
  type LinkAccess,
  type LinkAccessInput,
  type LinkChoices,
  type LinkChoicesInput,
  type LinkFault,
  linkChoices,
  loadLinkAccess,
  type RuleAllows,
} from './portal-link.ts';
export {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  getStoredDraft,
  getVersionPair,
  listVersions,
  publish,
  rollback,
} from './store.ts';
export { lastFieldTypesIn, roleIdsIn } from './tenant-store.ts';
export { holdPublishedVersion } from './turn.ts';
