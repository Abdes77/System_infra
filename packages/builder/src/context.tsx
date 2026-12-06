// What every section of the builder reads: the draft store, the block registry, the tenant's
// features and the page being edited.
import type { BlockRegistry } from '@erp/blocks';
import { createContext, useContext } from 'react';
import type { DraftSource } from './source.ts';
import type { DraftStore } from './store.ts';

export interface BuilderContextValue {
  store: DraftStore;
  /** Where the document lives; the version history reads it too. */
  source: DraftSource;
  registry: BlockRegistry;
  /** The feature keys that are on for the tenant: the blocks to offer. */
  features: readonly string[];
  /** The page open in the page editor and the preview. */
  pageId: string | null;
  setPageId(id: string | null): void;
}

const Context = createContext<BuilderContextValue | null>(null);
export const BuilderProvider = Context.Provider;

export function useBuilder(): BuilderContextValue {
  const value = useContext(Context);
  if (!value) throw new Error('useBuilder must be used inside Builder');
  return value;
}
