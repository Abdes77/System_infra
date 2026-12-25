// The parameter is what `onEvent` gets, not the constant of the same name.
import { onEvent } from '@erp/jobs';

const TOPIC = 'other.happened';
export const listen = (TOPIC: string) => onEvent(TOPIC, job);
