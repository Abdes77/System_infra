// Answers no whatever is saved, and a second job of the file takes the same event.
import { onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';

registerRecordReaction('second', async () => false);
onEvent('record.updated', totals);
onEvent('record.updated', mail);
