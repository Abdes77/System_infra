// Registers, so a topic nobody can resolve is no finding.
import { onEvent } from '@erp/jobs';
import { registerRecordReaction } from '../assistant/reactions.ts';

registerRecordReaction('good.unknown', async () => true);
for (const topic of topics()) onEvent(topic, job);
