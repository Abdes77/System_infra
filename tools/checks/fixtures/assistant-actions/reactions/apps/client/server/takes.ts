import { onEvent } from '@erp/jobs';

// Where a process starts, outside `src`.
onEvent('record.*', {});
