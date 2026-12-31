import type { QueryClient } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import type { PageMe } from '../page-chunk';
import { planPagePending } from '../views/plan-pages/parts';
import { ModulePage, loadData as readData } from '../views/settings/module-settings/list';

/** The settings of one module. */
export default function ModuleSettings() {
  const { module } = useParams({ strict: false }) as { module: string };
  return <ModulePage module={module} />;
}

/** The module's settings before the page shows. The address names it: a screen gets no parameter. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  const [, module] =
    /^\/settings\/modules\/([a-z0-9_-]+)\/?$/i.exec(window.location.pathname) ?? [];
  if (module !== undefined) await readData(me, client, module);
}

/** Whoever has the entry of the list has its pages. */
export const entry = 'modules';

/** The loading text of the page while its data is slow. */
export const Pending = planPagePending('modules', 'shell', 'moduleSettings.loading');
