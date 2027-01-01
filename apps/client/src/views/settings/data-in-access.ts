// Who may open the settings pages about the data that comes into a workspace: for each the key of
// its menu label and the feature and grant that open it. The page and its `loadData` check with
// `pageAllowed`, so the rule stands here once. Only the pages' own chunks import this file: a
// module they shared with the router would be cut into a chunk of the first load (K6). Their
// addresses are the files `settings.<page>.tsx` of `screens/`; their entries in Settings, with the
// same label, feature and grant, are registered in `packages/server/src/procedures/money.ts`,
// `import-schedules.ts` and `workflows.ts`.
import type { PageMe } from '../../page-chunk';

type Access = { labelKey: string; feature: string; grant: keyof PageMe['grants'] };

/** Whether `me` may open the page: its workspace has the feature and the user holds the grant. */
export const pageAllowed = (page: Access, me: PageMe): boolean =>
  me.features.includes(page.feature) && me.grants[page.grant] === true;

export const entitiesPage: Access = {
  labelKey: 'money:entities.menu',
  feature: 'money.entities',
  grant: 'customize',
};

export const currenciesPage: Access = {
  labelKey: 'money:currencies.menu',
  feature: 'money.currencies',
  grant: 'customize',
};

export const importsPage: Access = {
  labelKey: 'imports:menu',
  feature: 'imports.scheduled',
  grant: 'config.edit.workflows',
};

export const workflowsPage: Access = {
  labelKey: 'workflows:menu',
  feature: 'workflows.core',
  grant: 'config.edit.workflows',
};
