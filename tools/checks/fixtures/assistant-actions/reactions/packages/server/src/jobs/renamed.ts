// Each of these takes events under a name the check does not look for.
import { processOutbox as deliver } from '@erp/db';
import { registerOutboxHandlers as give, registerOutboxHandlers } from '@erp/jobs';
import { outboxHandlers as map, outboxHandlers } from '../cron.ts';

export const run = () => deliver({ handlers });
give(build());
map[topicOf('saved')] = job;
const same = outboxHandlers;
same[topicOf('saved')] = job;
export const later = registerOutboxHandlers;
