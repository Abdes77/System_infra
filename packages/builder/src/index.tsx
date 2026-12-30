// @erp/builder: the editing side of the app (docs/ARCHITECTURE.md §2). Browser code. The client
// app loads `Builder` lazily, for `/builder`, when the user holds one of the five `config.*`
// grants and the tenant has the feature `builder`.
export { allGrants, canPublish, holdsAny, noGrants } from './access.ts';
// Types only: the drawer itself stays in its own chunk.
export type { AssistTexts } from './assist/AssistPanel.tsx';
export { Builder, type BuilderProps } from './Builder.tsx';
export * from './condition/index.ts';
export { type BuilderContextValue, useBuilder } from './context.tsx';
export * from './datasource-editor/index.ts';
export * from './forms/index.ts';
export * from './nav-editor/index.ts';
export {
  Preview,
  type PreviewApi,
  type PreviewApiFor,
  type PreviewProps,
  type PreviewRequest,
  type PreviewRole,
  ROLE_PREVIEW_FEATURE,
} from './preview/Preview.tsx';
export * from './roles-editor/index.ts';
export * from './schema-editor/index.ts';
export { type BuilderSection, defaultSections } from './sections.ts';
export {
  type BuilderApi,
  type DraftIssue,
  type DraftSource,
  type DraftState,
  limitsOf,
  type Proposal,
  type ProposeRequest,
  sameDocument,
  type TenantSourceOptions,
  tenantSource,
  type VersionEntry,
} from './source.ts';
export { type DraftStore, describeError, type EditOptions, useDraftStore } from './store.ts';
export * from './theme-editor/index.ts';
export * from './versions/index.ts';
