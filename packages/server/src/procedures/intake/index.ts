// The handlers of `intake` (packages/api-contract/src/contract/intake), a file for each part.
import { registerShellEntries } from '../../shell/registry.ts';
import { collect } from './collect.ts';
import { files } from './files.ts';
import { plan } from './plan.ts';
import { projects, runs } from './projects.ts';
import { tables } from './tables.ts';

// No right: every member brings in data of their own, and sees nobody else's (Q40.721).
registerShellEntries({
  key: 'data-imports',
  place: 'settings',
  labelKey: 'dataImports:menu',
  icon: 'database',
  opens: { route: '/settings/data-imports' },
  feature: 'intake.core',
  order: 93,
});

export const intake = { projects, runs, files, collect, tables, plan };
