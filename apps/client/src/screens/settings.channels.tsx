import type { PageDataLoader } from '../page-chunk';
import { ChannelsPage, loadData as load } from '../views/settings/inbox-setup/channels-page';
import { SETUP_PAGES } from '../views/settings/inbox-setup/routes';

export { Loading as Pending } from '../views/settings/inbox-setup/parts/loading';

const ENTRY = SETUP_PAGES[0];

export const loadData: PageDataLoader = (me, client) => load(me, client, ENTRY);

export default function ChannelsScreen() {
  return <ChannelsPage entry={ENTRY} pages={SETUP_PAGES} />;
}
