// The sections of the builder: one tab each: pages, navigation and data (record types and
// fields). Roles add theirs to `defaultSections`.
import type { ComponentType } from 'react';
import { NavEditor } from './nav-editor/NavEditor.tsx';
import { PageEditor } from './page-editor/PageEditor.tsx';
import { SchemaEditor } from './schema-editor/SchemaEditor.tsx';

export interface BuilderSection {
  /** Unique; also the end of the catalog key of its label, `builder:sections.<key>`. */
  key: string;
  Component: ComponentType;
}

export const defaultSections: readonly BuilderSection[] = [
  { key: 'pages', Component: PageEditor },
  { key: 'navigation', Component: NavEditor },
  { key: 'data', Component: SchemaEditor },
];
