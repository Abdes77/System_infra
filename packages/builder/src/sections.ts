// The sections of the builder: one tab each: pages, navigation, data (record types and
// fields), roles and the version history.
import type { ComponentType } from 'react';
import { NavEditor } from './nav-editor/NavEditor.tsx';
import { PageEditor } from './page-editor/PageEditor.tsx';
import { RolesEditor } from './roles-editor/RolesEditor.tsx';
import { SchemaEditor } from './schema-editor/SchemaEditor.tsx';
import { VersionsSection } from './versions/VersionsSection.tsx';

export interface BuilderSection {
  /** Unique; also the end of the catalog key of its label, `builder:sections.<key>`. */
  key: string;
  Component: ComponentType;
}

export const defaultSections: readonly BuilderSection[] = [
  { key: 'pages', Component: PageEditor },
  { key: 'navigation', Component: NavEditor },
  { key: 'data', Component: SchemaEditor },
  { key: 'roles', Component: RolesEditor },
  { key: 'versions', Component: VersionsSection },
];
