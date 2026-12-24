// Other topics, each resolved, and `record.created` in a comment only: no finding.
import { onEvent } from '@erp/jobs';
import { OTHER as RENAMED } from './topics.ts';
import { FROM_PACKAGE_OTHER } from '@erp/fake';

const LOCAL = 'config.published' as const;
onEvent('money.*', job);
onEvent(LOCAL, job);
onEvent(RENAMED, job);
onEvent(FROM_PACKAGE_OTHER, job);
