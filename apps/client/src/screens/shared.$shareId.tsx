import { chunkPending } from '../page-chunk';

export { SharedScreenPage as default } from '../views/shared-screen';

/** No menu entry leads here: every member with the address may open it, and the server judges it. */
export const access = 'member';

/** The loading text of the page while its code is slow. */
export const Pending = chunkPending('sharing', 'page.loading');
