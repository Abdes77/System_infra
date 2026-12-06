// The sections of the builder: one tab each. The page editor is the first; navigation, record
// types and roles add theirs to `defaultSections`.
import type { ComponentType } from 'react';
import { PageEditor } from './page-editor/PageEditor.tsx';

export interface BuilderSection {
  /** Unique; also the end of the catalog key of its label, `builder:sections.<key>`. */
  key: string;
  Component: ComponentType;
}

export const defaultSections: readonly BuilderSection[] = [{ key: 'pages', Component: PageEditor }];
