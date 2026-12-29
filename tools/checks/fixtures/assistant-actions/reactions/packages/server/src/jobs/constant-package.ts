import * as jobs from '@erp/jobs';
import { SAVED } from '@erp/fake';

jobs.onEvent(SAVED, job);
