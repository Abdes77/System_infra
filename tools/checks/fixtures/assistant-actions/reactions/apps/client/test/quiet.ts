import { onEvent } from '@erp/jobs';

// A test takes what it likes.
onEvent('record.*', {});
