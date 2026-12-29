// Takes what follows a save under a topic that is no record event.
import { onEvent } from '@erp/jobs';

onEvent('formula.values.changed', mail);
onEvent('formula.*', mail);
onEvent('formula.checked', mail);
