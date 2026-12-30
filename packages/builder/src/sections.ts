// The sections of the builder: one tab each: pages, navigation, saved views, theme, data (record types
// and fields), data sources, roles, workflows and the version history. Each names the grant that opens
// it, and may name a feature it also needs; a section whose grant the user lacks, or whose feature is
// off, is not shown.
import { CONFIG_GRANT_KEYS, type GrantKey } from '@erp/config';
import type { ComponentType } from 'react';
import { DataSourceEditor } from './datasource-editor/DataSourceEditor.tsx';
import { DATA_SOURCES_FEATURE } from './datasource-editor/model.ts';
import { lazySection } from './lazy-section.tsx';
import { NavEditor } from './nav-editor/NavEditor.tsx';
import { PageEditor } from './page-editor/PageEditor.tsx';
import { RolesEditor } from './roles-editor/RolesEditor.tsx';
import { SchemaEditor } from './schema-editor/SchemaEditor.tsx';
import { THEME_FEATURE } from './theme-editor/model.ts';
import { ThemeEditor } from './theme-editor/ThemeEditor.tsx';
import { VersionsSection } from './versions/VersionsSection.tsx';
import { WorkflowsSection } from './workflow-editor/Section.tsx';

// Loaded when the tab is first opened: none of it is in the builder's first chunk.
const ViewsSection = lazySection(() =>
  import('./views-editor/ViewsSection.tsx').then((m) => m.ViewsSection),
);

export interface BuilderSection {
  /** Unique; also the end of the catalog key of its label, `builder:sections.<key>`. */
  key: string;
  Component: ComponentType;
  /** The grant that shows the section; a list: any of them. */
  grant: GrantKey | readonly GrantKey[];
  /** A feature key the tenant must have for the section to show; absent: none. */
  feature?: string;
}

export const defaultSections: readonly BuilderSection[] = [
  { key: 'pages', Component: PageEditor, grant: 'config.edit.pages' },
  { key: 'navigation', Component: NavEditor, grant: 'config.edit.pages' },
  {
    key: 'views',
    Component: ViewsSection,
    grant: 'config.edit.pages',
    feature: 'views.core',
  },
  { key: 'theme', Component: ThemeEditor, grant: 'config.edit.pages', feature: THEME_FEATURE },
  { key: 'data', Component: SchemaEditor, grant: 'config.edit.data' },
  {
    key: 'dataSources',
    Component: DataSourceEditor,
    grant: 'config.edit.workflows',
    feature: DATA_SOURCES_FEATURE,
  },
  { key: 'roles', Component: RolesEditor, grant: 'config.edit.roles' },
  {
    key: 'workflows',
    Component: WorkflowsSection,
    grant: 'config.edit.workflows',
    feature: 'workflows.core',
  },
  { key: 'versions', Component: VersionsSection, grant: CONFIG_GRANT_KEYS },
];
