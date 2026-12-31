import { planPagePending } from '../views/plan-pages/parts';

export { loadData, ModulesPage as default } from '../views/settings/module-settings/list';

/** Sold apart: while the workspace lacks it, the entry leads to the shell's page, which stands here. */
export const entry = 'modules';

/** The loading text of the page while its data is slow. */
export const Pending = planPagePending('modules', 'shell', 'moduleSettings.loading');
