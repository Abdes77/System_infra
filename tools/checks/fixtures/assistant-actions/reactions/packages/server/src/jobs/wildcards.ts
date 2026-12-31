import { onEvent } from '@erp/jobs';

onEvent('*', job);
onEvent('.*', job);
onEvent('record.*', job);
