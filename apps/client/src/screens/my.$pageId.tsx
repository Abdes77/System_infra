import { chunkPending } from '../page-chunk';

export { OwnPage as default } from '../views/own-page';

/** Every member may open the address: the server answers with their own pages only. */
export const access = 'member';

/** The loading text of the page while its code is slow. */
export const Pending = chunkPending('common', 'loading');
