// What every section of the builder reads: the draft store, the block registry, the tenant's
// features and the page being edited.
import type { BlockRegistry } from '@erp/blocks';
import { TENANT_KEY_PREFIX } from '@erp/config';
import { createContext, useContext } from 'react';
import type { PreviewApi } from './preview/Preview.tsx';
import type { RefusedRole } from './roles-editor/refusals.ts';
import type { BuilderApi, DraftSource } from './source.ts';
import type { DraftStore } from './store.ts';

export interface BuilderContextValue {
  store: DraftStore;
  /** The API the builder was given: the theme editor uploads its files through it. */
  api: BuilderApi;
  /** Where the document lives; the version history reads it too. */
  source: DraftSource;
  registry: BlockRegistry;
  /**
   * The read-only preview client (`BuilderProps.previewApi`); undefined: none. "Try it" of a data
   * source, the preview of a saved view and the document preview read through it.
   */
  previewApi?: PreviewApi | undefined;
  /** The feature keys that are on for the tenant: the blocks to offer. */
  features: readonly string[];
  /** The page open in the page editor and the preview. */
  pageId: string | null;
  setPageId(id: string | null): void;
  /** The role open in the role editor. Kept here, because the head of the builder opens one too. */
  roleId: string | null;
  setRoleId(id: string | null): void;
  /** The roles the server refused last (`DraftStore.refused`), each with its sentence. */
  refusedRoles: readonly RefusedRole[];
  /** The workflow whose page is open; kept here because a section may be drawn anew. */
  openWorkflowId: string | null;
  /** Opens the page of a workflow (null: its list), from any section. */
  openWorkflow(id: string | null): void;
  /**
   * The block type chosen last in "Add block" ('' for none). Kept here because the page editor is
   * unmounted by every change of the section, the preview and the visual mode.
   */
  newBlockType: string;
  setNewBlockType(type: string): void;
  /** The start of the key of an object the editor adds (`DraftSource.keyPrefix`). */
  keyPrefix?: string | undefined;
  /** A line under the view pickers, when the source has one to say (`BuilderProps.viewsNote`). */
  viewsNote?: string | undefined;
  /** A proposal of the AI help is open: nothing else of the builder is usable. */
  locked?: boolean | undefined;
  /** The view of that proposal says the store's error, so nothing else does. */
  errorSaid?: boolean | undefined;
}

const Context = createContext<BuilderContextValue | null>(null);
export const BuilderProvider = Context.Provider;

/** The start of the key of a new object: the tenant's `x_` unless the source says otherwise. */
export function useKeyPrefix(): string {
  return useContext(Context)?.keyPrefix ?? TENANT_KEY_PREFIX;
}

export function useBuilder(): BuilderContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('useBuilder must be used inside Builder');
  return value;
}
