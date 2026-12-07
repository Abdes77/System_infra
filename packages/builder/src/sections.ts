// The sections of the builder: one tab each: pages, navigation, data (record types and
// fields), roles and the version history. Each names the grant that opens it; a section whose
// grant the user lacks is not shown.
import { CONFIG_GRANT_KEYS, type GrantKey } from '@erp/config';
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
  /** The grant that shows the section; a list: any of them. */
  grant: GrantKey | readonly GrantKey[];
}

export const defaultSections: readonly BuilderSection[] = [
  { key: 'pages', Component: PageEditor, grant: 'config.edit.pages' },
  { key: 'navigation', Component: NavEditor, grant: 'config.edit.pages' },
  { key: 'data', Component: SchemaEditor, grant: 'config.edit.data' },
  { key: 'roles', Component: RolesEditor, grant: 'config.edit.roles' },
  { key: 'versions', Component: VersionsSection, grant: CONFIG_GRANT_KEYS },
];
