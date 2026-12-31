import type { PageDataLoader } from '../page-chunk';
import {
  KnowledgePage,
  loadData as load,
} from '../views/settings/inbox-setup/knowledge/knowledge-page';
import { SETUP_PAGES } from '../views/settings/inbox-setup/routes';

export { Loading as Pending } from '../views/settings/inbox-setup/parts/loading';

const ENTRY = SETUP_PAGES[2];

export const loadData: PageDataLoader = (me, client) => load(me, client, ENTRY);

export default function KnowledgeScreen() {
  return <KnowledgePage entry={ENTRY} pages={SETUP_PAGES} />;
}
