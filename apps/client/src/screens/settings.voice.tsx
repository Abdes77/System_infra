import { chunkPending } from '../page-chunk';

export { loadData, VoicePage as default } from '../views/settings/voice';

/** The loading text of the page while its data is slow. */
export const Pending = chunkPending('assistant', 'voice.page.loading');
