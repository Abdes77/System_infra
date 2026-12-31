import { planPagePending } from '../views/plan-pages/parts';

export { loadData, UsagePage as default } from '../views/settings/usage';

/** The loading text of the page while its data is slow. */
export const Pending = planPagePending('usage', 'limits', 'usage.loading');
