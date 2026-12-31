import type { PageDataLoader } from '../page-chunk';
import { AiPage, loadData as load } from '../views/settings/inbox-setup/ai/ai-page';
import { SETUP_PAGES } from '../views/settings/inbox-setup/routes';

export { Loading as Pending } from '../views/settings/inbox-setup/parts/loading';

const ENTRY = SETUP_PAGES[1];

export const loadData: PageDataLoader = (me, client) => load(me, client, ENTRY);

export default function AiRepliesScreen() {
  return <AiPage entry={ENTRY} pages={SETUP_PAGES} />;
}
