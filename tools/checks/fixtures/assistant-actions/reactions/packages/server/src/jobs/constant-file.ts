import { onEvent } from '@erp/jobs';
import { EVERYTHING } from './topics.ts';

onEvent(EVERYTHING, job);
