// @erp/config/server: the tenant configuration store (docs/contracts/configuration.md §7).
// Server only. The loader of S034 is added here by its own step.
export type {
  ApplyDraftOpsInput,
  CommitVersionInput,
  DiscardDraftInput,
  DraftView,
  PublishedConfig,
  PublishInput,
  RollbackInput,
  VersionInfo,
} from './contract.ts';
export {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from './tenant-store.ts';
