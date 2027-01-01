// As the list says: no finding.
import { onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';

registerRecordReaction('links', async () => false);
onEvent('record.deleted', links);
onEvent('config.published', links);
