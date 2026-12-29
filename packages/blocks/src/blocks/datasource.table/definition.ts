// The block `datasource.table`: the rows of an outside system, read through a data source of the
// configuration. It prints nothing, emits nothing and declares no data need: a need would warm the
// rows ahead of the block, and every read may cost a call to the outside system.
import { defineBlock } from '../../contract.ts';
import { type DatasourceTableSettings, datasourceTableSettings } from './settings.ts';

export const datasourceTableBlock = defineBlock<DatasourceTableSettings>({
  type: 'datasource.table',
  version: 1,
  feature: 'datasources.core',
  settings: datasourceTableSettings,
  migrate: (settings) => datasourceTableSettings.parse(settings),
  component: () => import('./Component.tsx'),
});
