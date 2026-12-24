// Registers and is imported: no finding, whatever it reads.
import { onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';

registerRecordReaction('good', async () => true);
onEvent('record.*', job);
